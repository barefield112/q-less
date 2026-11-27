import { memo, type CSSProperties, type PointerEvent } from 'react';
import type { CellStatus } from '../game/board';

/** The DOM nodes the roll animations drive, registered per die. */
export interface DieParts {
  fly: HTMLDivElement | null;
  hop: HTMLDivElement | null;
  body: HTMLDivElement | null;
}

export interface DieProps {
  id: number;
  /** The die's six faces; the rolled letter is shown on top. */
  faces: string;
  letter: string;
  size: number;
  /** Centre of the die in table pixels. */
  x: number;
  y: number;
  rot: number;
  /** How far the die is lifted off the felt, in pixels. */
  lift: number;
  status: CellStatus;
  selected: boolean;
  dragging: boolean;
  /** "r,c" when the die sits on a cell, so dropping onto it targets that cell. */
  dropKey?: string;
  parts: DieParts;
  onPointerDown: (e: PointerEvent<HTMLElement>, id: number) => void;
}

/**
 * Transform for the cube itself. The function list is the same in every state
 * so CSS transitions and the roll's tumble animation interpolate cleanly.
 */
export const bodyTransform = (size: number, rot: number, lift = 0, rx = 0, ry = 0) =>
  `rotateZ(${rot}deg) translateZ(${size / 2 + lift}px) rotateX(${rx}deg) rotateY(${ry}deg)`;

/** Order the faces so the rolled letter is on top; the rest go round the sides. */
function arrangeFaces(faces: string, letter: string) {
  const top = Math.max(0, faces.indexOf(letter));
  const rest = [...faces.slice(0, top), ...faces.slice(top + 1)];
  return { top: faces[top], north: rest[0], east: rest[1], south: rest[2], west: rest[3], bottom: rest[4] };
}

export const Die = memo(function Die(props: DieProps) {
  const { id, faces, letter, size, x, y, rot, lift, status, selected, dragging, dropKey, parts, onPointerDown } = props;
  const f = arrangeFaces(faces, letter);
  const shadowOffset = lift * 0.45;

  return (
    <div
      className={`die-wrap${dragging ? ' dragging' : ''}${selected ? ' selected' : ''}`}
      data-drop={dropKey}
      style={
        {
          width: size,
          height: size,
          '--s': `${size}px`,
          transform: `translate3d(${x - size / 2}px, ${y - size / 2}px, 0)`,
        } as CSSProperties
      }
      onPointerDown={(e) => onPointerDown(e, id)}
      onClick={(e) => e.stopPropagation()}
      role="button"
      aria-label={`Die showing ${letter}`}
      aria-pressed={selected}
    >
      <div className="die-fly" ref={(el) => void (parts.fly = el)}>
        <div
          className="die-shadow"
          style={{
            transform: `translate(${shadowOffset * 0.6}px, ${shadowOffset}px) rotate(${rot}deg) scale(${1 + lift / (size * 3)})`,
          }}
        />
        <div className="die-hop" ref={(el) => void (parts.hop = el)}>
          <div className="die-body" ref={(el) => void (parts.body = el)} style={{ transform: bodyTransform(size, rot, lift) }}>
            <div className="core core-z" />
            <div className="core core-x" />
            <div className="core core-y" />
            <div className={`face top ${status}`}>{f.top}</div>
            <div className="face north">{f.north}</div>
            <div className="face east">{f.east}</div>
            <div className="face south">{f.south}</div>
            <div className="face west">{f.west}</div>
            <div className="face bottom">{f.bottom}</div>
          </div>
        </div>
      </div>
    </div>
  );
});
