import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { Pos } from '../game/board';

export type DropTarget = { kind: 'cell'; pos: Pos } | { kind: 'felt' };

export interface DragState {
  id: number;
  /** Centre of the dragged die, in table pixels. */
  x: number;
  y: number;
  over: DropTarget | null;
}

interface Point {
  x: number;
  y: number;
}

/** Pixels the pointer must travel before a press becomes a drag (otherwise it is a tap). */
const DRAG_THRESHOLD = 6;

/** Drop zones are marked data-drop="felt" or data-drop="r,c" (cells, and dice sitting on cells). */
function targetAt(x: number, y: number): DropTarget | null {
  const drop = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop;
  if (!drop) return null;
  if (drop === 'felt') return { kind: 'felt' };
  const [r, c] = drop.split(',').map(Number);
  return { kind: 'cell', pos: { r, c } };
}

const sameTarget = (a: DropTarget | null, b: DropTarget | null) =>
  a === b ||
  (!!a && !!b && a.kind === b.kind &&
    (a.kind === 'felt' || (b.kind === 'cell' && a.pos.r === b.pos.r && a.pos.c === b.pos.c)));

/**
 * Drag dice around the table with pointer events (mouse, touch and pen).
 * The die itself follows the pointer; when released, its new home position
 * changes and a CSS transition slides it into place.
 */
export function useDiceDrag(
  tableRef: RefObject<HTMLElement | null>,
  handlers: {
    onDrop: (id: number, target: DropTarget, centre: Point) => void;
    onTap: (id: number) => void;
  },
) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const handlersRef = useRef(handlers);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    handlersRef.current = handlers;
  });
  useEffect(() => () => cleanupRef.current?.(), []);

  /** `home` is the die's current centre in table pixels. */
  const startDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, id: number, home: Point) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (cleanupRef.current || !tableRef.current) return; // already dragging with another finger
      e.preventDefault();

      const table = tableRef.current.getBoundingClientRect();
      const local = (ev: { clientX: number; clientY: number }) => ({
        x: ev.clientX - table.left,
        y: ev.clientY - table.top,
      });
      const start = local(e);
      const grab = { x: start.x - home.x, y: start.y - home.y };
      const pointerId = e.pointerId;
      let moved = false;
      let over: DropTarget | null = null;

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const p = local(ev);
        if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < DRAG_THRESHOLD) return;
        moved = true;
        const next = targetAt(ev.clientX, ev.clientY);
        if (!sameTarget(next, over)) over = next;
        setDrag({ id, x: p.x - grab.x, y: p.y - grab.y, over });
      };

      const onEnd = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        cleanup();
        setDrag(null);
        if (ev.type === 'pointercancel') return;
        if (!moved) {
          handlersRef.current.onTap(id);
          return;
        }
        const target = targetAt(ev.clientX, ev.clientY);
        const p = local(ev);
        if (target) handlersRef.current.onDrop(id, target, { x: p.x - grab.x, y: p.y - grab.y });
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        cleanupRef.current = null;
      };

      cleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },
    [tableRef],
  );

  return { drag, startDrag };
}
