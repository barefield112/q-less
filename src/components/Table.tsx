import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from 'react';
import { BOARD_SIZE, type CellStatus, type Pos } from '../game/board';
import { DICE } from '../game/dice';
import { computeLayout, mulberry32, type TableLayout } from '../game/layout';
import { dieTilt, type GameAction, type GameState } from '../game/state';
import { bodyTransform, Die, type DieParts } from './Die';
import { useDiceDrag, type DropTarget } from './useDiceDrag';

/**
 * The roll, step by step:
 *   collecting – (new roll only) the cup appears and the old dice slide into it
 *   shaking    – the cup rattles, then settles upright
 *   tipping    – the cup tips over onto its side
 *   pouring    – the dice tumble out of its mouth one after another and bounce
 *                onto their cells while the cup lifts away
 */
export type RollPhase = 'idle' | 'collecting' | 'shaking' | 'tipping' | 'pouring';

const reducedMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** `?slowmo=5` plays the roll five times slower — handy for tuning the animation. */
const slowmo =
  (typeof window !== 'undefined' && Number(new URLSearchParams(window.location.search).get('slowmo'))) || 1;
const speed = reducedMotion ? 0.001 : slowmo;

const BASE_TIMING = {
  arrive: 260, // cup fades in
  collect: 520, // each old die's slide into the cup
  collectStagger: 16,
  shake: 1000,
  tip: 320,
  stagger: 42, // gap between dice leaving the cup
  flight: 950, // each die's trip from the cup to its cell, bounces included
  leaveDelay: 140, // after the dice start pouring, the cup lifts away
  leave: 380,
};
/** Animation timings in ms (scaled by slow motion / reduced motion). */
export const TIMING = Object.fromEntries(
  Object.entries(BASE_TIMING).map(([k, v]) => [k, v * speed]),
) as typeof BASE_TIMING;
const FLIGHT_SPREAD = 1.15; // longest flight relative to TIMING.flight

/** How long each roll phase lasts before the next one begins. */
export const PHASE_MS: Record<Exclude<RollPhase, 'idle'>, number> = {
  collecting: TIMING.arrive + TIMING.collect + 11 * TIMING.collectStagger + 40 * speed,
  shaking: TIMING.shake,
  tipping: TIMING.tip,
  pouring: 11 * TIMING.stagger + TIMING.flight * FLIGHT_SPREAD + 60 * speed,
};

interface TableProps {
  game: GameState;
  tileStatus: CellStatus[];
  phase: RollPhase;
  solved: boolean;
  dispatch: (action: GameAction) => void;
}

function useElementSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Must match the resting angle in the cup-tip keyframes (CSS). */
const CUP_TIP_DEG = 112;

/** Where the cup sits, and where its opening ends up once it has tipped over. */
function cupGeometry(layout: TableLayout) {
  const width = Math.min(Math.max(layout.cell * 3.2, 90), 170);
  const height = width * 1.15;
  const cx = layout.width / 2;
  const cy = layout.height / 2;
  // The cup tips anticlockwise about a pivot 90% of the way down (transform-origin
  // in CSS). Its opening is the centre of the rim, 13% of the way down.
  const pivot = { x: cx, y: cy - height / 2 + height * 0.9 };
  const len = height * (0.9 - 0.13);
  const a = (CUP_TIP_DEG * Math.PI) / 180;
  const along = (t: number) => ({ x: pivot.x - t * len * Math.sin(a), y: pivot.y - t * len * Math.cos(a) });
  return {
    width,
    height,
    cx,
    cy,
    /** Inside the tipped cup, hidden under its body: where poured dice start. */
    inside: along(0.45),
    /** The tipped cup's opening: where poured dice come out. */
    mouth: along(1.05),
  };
}

export function Table({ game, tileStatus, phase, solved, dispatch }: TableProps) {
  const { tiles, positions, scatterSeed, rollKey } = game;
  const tableRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(tableRef);
  // Skip layout until the table has real size (e.g. a collapsed or not-yet-laid-out page).
  const layout = useMemo(
    () => (size && size.w > 40 && size.h > 40 ? computeLayout(size.w, size.h) : null),
    [size],
  );
  const parts = useRef<DieParts[]>(tiles.map(() => ({ fly: null, hop: null, body: null }))).current;
  const animations = useRef<Animation[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [prevRoll, setPrevRoll] = useState(rollKey);
  if (prevRoll !== rollKey) {
    setPrevRoll(rollKey);
    setSelected(null);
  }
  const locked = phase !== 'idle';

  /**
   * Centre of a die's cell, and how crooked it sits there. Dice keep their
   * landing tilt until they're moved or become part of a word.
   */
  const home = useCallback(
    (id: number) => {
      if (!layout) return { x: 0, y: 0, rot: 0 };
      const pos = positions[id];
      return {
        x: layout.gridLeft + (pos.c + 0.5) * layout.cell,
        y: layout.gridTop + (pos.r + 0.5) * layout.cell,
        rot: tileStatus[id] === 'neutral' ? dieTilt(game, id) : 0,
      };
    },
    [layout, positions, game, tileStatus],
  );

  const move = (id: number, to: Pos) => {
    dispatch({ type: 'move', id, to });
    setSelected(null);
  };

  const { drag, startDrag } = useDiceDrag(tableRef, {
    // Dropped off the grid? The die just slides back to its cell.
    onDrop: (id, target: DropTarget) => {
      if (target.kind === 'cell') move(id, target.pos);
    },
    onTap: (id) => {
      // Tap a die to pick it up, then tap a cell to put it down.
      // Tapping another die while holding one swaps them.
      if (selected !== null && selected !== id) move(selected, positions[id]);
      else setSelected(selected === id ? null : id);
    },
  });

  const onDiePointerDown = useCallback(
    (e: PointerEvent<HTMLElement>, id: number) => {
      if (!locked) startDrag(e, id, home(id));
    },
    [locked, startDrag, home],
  );

  // Stable handler (via a ref) so the memoised grid doesn't re-render on every drag frame.
  const cellClickRef = useRef<(pos: Pos) => void>(() => {});
  useEffect(() => {
    cellClickRef.current = (pos) => {
      if (selected !== null && !locked) move(selected, pos);
    };
  });
  const onCellClick = useCallback((pos: Pos) => cellClickRef.current(pos), []);

  // Tapping the felt puts a picked-up die back down where it was.
  const onFeltClick = () => setSelected(null);

  // ---- Roll animations (Web Animations API, driven by the roll phase) ----
  useLayoutEffect(() => {
    if (!layout) return;
    const cup = cupGeometry(layout);
    const run = (el: Element | null, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
      if (el) animations.current.push(el.animate(frames, opts));
    };
    const cancelAll = () => {
      animations.current.forEach((a) => a.cancel());
      animations.current = [];
    };

    if (phase === 'collecting') {
      // The old dice hop up and slide into the cup (hidden under it, at its centre).
      cancelAll();
      tiles.forEach(({ id }) => {
        const h = home(id);
        const opts: KeyframeAnimationOptions = {
          duration: TIMING.collect,
          delay: TIMING.arrive + id * TIMING.collectStagger,
          easing: 'cubic-bezier(.45,0,.75,.55)',
          fill: 'forwards',
        };
        // No opacity anywhere: fading an element flattens the 3D cube inside it.
        run(parts[id].fly, [
          { transform: 'translate(0px, 0px) scale(1)' },
          { transform: `translate(${cup.cx - h.x}px, ${cup.cy - h.y}px) scale(.45)` },
        ], opts);
        run(parts[id].hop, [
          { transform: 'translateZ(0px)' },
          { transform: 'translateZ(40px)', offset: 0.35 },
          { transform: 'translateZ(30px)' },
        ], opts);
      });
    } else if (phase === 'shaking' || phase === 'tipping') {
      cancelAll(); // the dice are hidden inside the cup
    } else if (phase === 'pouring') {
      // One after another, each die slides out of the cup's opening, tumbles
      // through the air, lands on its cell, and bounces twice.
      cancelAll();
      const rng = mulberry32(scatterSeed ^ 0x5eed);
      const order = tiles.map((t) => t.id).sort(() => rng() - 0.5);
      const size = layout.cell - 4;
      const fall = 'cubic-bezier(.45,0,1,.65)'; // speeding up towards the felt
      const rise = 'cubic-bezier(0,.35,.55,1)'; // slowing towards the top of a bounce
      order.forEach((id, i) => {
        const h = home(id);
        const opts: KeyframeAnimationOptions = {
          duration: TIMING.flight * (1 + rng() * (FLIGHT_SPREAD - 1)),
          delay: i * TIMING.stagger,
          fill: 'backwards', // while waiting its turn, the die sits inside the cup
        };
        const spin = () => (rng() < 0.5 ? -1 : 1) * (360 + rng() * 270);
        const at = (p: { x: number; y: number }) => `translate(${p.x - h.x}px, ${p.y - h.y}px)`;
        run(parts[id].fly, [
          { transform: `${at(cup.inside)} scale(.6)`, easing: 'linear' },
          { transform: `${at(cup.mouth)} scale(.75)`, offset: 0.1, easing: 'cubic-bezier(.2,.6,.35,1)' },
          { transform: 'translate(0px, 0px) scale(1)', offset: 0.78 },
          { transform: 'translate(0px, 0px) scale(1)' },
        ], opts);
        run(parts[id].hop, [
          { transform: 'translateZ(30px)', easing: rise },
          { transform: 'translateZ(95px)', offset: 0.26, easing: fall },
          { transform: 'translateZ(0px)', offset: 0.56, easing: rise },
          { transform: 'translateZ(22px)', offset: 0.67, easing: fall },
          { transform: 'translateZ(0px)', offset: 0.78, easing: rise },
          { transform: 'translateZ(5px)', offset: 0.86, easing: fall },
          { transform: 'translateZ(0px)', offset: 0.93 },
          { transform: 'translateZ(0px)' },
        ], opts);
        run(parts[id].body, [
          { transform: bodyTransform(size, h.rot + spin() / 2, 0, spin(), spin()), easing: 'cubic-bezier(.25,.6,.4,1)' },
          { transform: bodyTransform(size, h.rot), offset: 0.78 },
          { transform: bodyTransform(size, h.rot) },
        ], opts);
      });
    } else {
      // Idle: finished pour animations have no lasting effect; just forget them.
      animations.current = [];
    }
    // Only re-run when the phase changes (or the table first gets measured).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, layout === null]);

  // ---- Celebrate a solve: every die hops and spins ----
  const wasSolved = useRef(solved);
  useEffect(() => {
    if (solved && !wasSolved.current && phase === 'idle' && layout && !reducedMotion) {
      tiles.forEach(({ id }) => {
        const h = home(id);
        const size = layout.cell - 4;
        const opts = { duration: 650, delay: id * 60, easing: 'ease-in-out' };
        parts[id].hop?.animate(
          [
            { transform: 'translateZ(0px)' },
            { transform: `translateZ(${size * 1.4}px)`, offset: 0.45, easing: 'cubic-bezier(.5,0,1,.6)' },
            { transform: 'translateZ(0px)' },
          ],
          opts,
        );
        parts[id].body?.animate(
          [{ transform: bodyTransform(size, h.rot) }, { transform: bodyTransform(size, h.rot + 360) }],
          opts,
        );
      });
    }
    wasSolved.current = solved;
  }, [solved, phase, layout, tiles, home, parts]);

  const overKey = drag?.over?.kind === 'cell' ? `${drag.over.pos.r},${drag.over.pos.c}` : null;
  const cup = layout ? cupGeometry(layout) : null;

  return (
    <div ref={tableRef} className="table" data-drop="felt" onClick={onFeltClick}>
      {layout && (
        <>
          <Grid layout={layout} overKey={overKey} onCellClick={onCellClick} />
          <div className={`dice-layer${phase === 'shaking' || phase === 'tipping' ? ' in-cup' : ''}${locked ? ' locked' : ''}`}>
            {tiles.map((tile) => {
              const h = home(tile.id);
              const dragging = drag?.id === tile.id;
              const size = layout.cell - 4;
              const pos = positions[tile.id];
              return (
                <Die
                  key={tile.id}
                  id={tile.id}
                  faces={DICE[tile.id]}
                  letter={tile.letter}
                  size={size}
                  x={dragging ? drag.x : h.x}
                  y={dragging ? drag.y : h.y}
                  rot={h.rot}
                  lift={dragging ? size * 0.9 : selected === tile.id ? size * 0.35 : 0}
                  status={tileStatus[tile.id]}
                  selected={selected === tile.id}
                  dragging={dragging}
                  dropKey={pos ? `${pos.r},${pos.c}` : undefined}
                  parts={parts[tile.id]}
                  onPointerDown={onDiePointerDown}
                />
              );
            })}
          </div>
          {cup && phase !== 'idle' && (
            <div
              className={`cup ${phase}`}
              style={
                {
                  left: cup.cx - cup.width / 2,
                  top: cup.cy - cup.height / 2,
                  width: cup.width,
                  height: cup.height,
                  '--arrive-ms': `${TIMING.arrive}ms`,
                  '--shake-ms': `${TIMING.shake}ms`,
                  '--tip-ms': `${TIMING.tip}ms`,
                  '--leave-ms': `${TIMING.leave}ms`,
                  '--leave-delay': `${TIMING.leaveDelay}ms`,
                } as CSSProperties
              }
              aria-hidden
            >
              {/* The outer .cup fades in and lifts away; .cup-inner shakes and tips. */}
              <div className="cup-inner">
                <div className="cup-body">
                  <div className="cup-band top" />
                  <div className="cup-band bottom" />
                </div>
                <div className="cup-rim" />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const Grid = memo(function Grid({
  layout,
  overKey,
  onCellClick,
}: {
  layout: TableLayout;
  overKey: string | null;
  onCellClick: (pos: Pos) => void;
}) {
  const cells = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const key = `${r},${c}`;
      cells.push(
        <div
          key={key}
          data-drop={key}
          className={`cell${overKey === key ? ' over' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onCellClick({ r, c });
          }}
        />,
      );
    }
  }
  return (
    <div
      className="grid"
      style={{
        left: layout.gridLeft,
        top: layout.gridTop,
        width: layout.gridSize,
        height: layout.gridSize,
        gridTemplateColumns: `repeat(${BOARD_SIZE}, ${layout.cell}px)`,
        gridAutoRows: `${layout.cell}px`,
      }}
    >
      {cells}
    </div>
  );
});
