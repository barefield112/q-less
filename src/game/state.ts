import { DICE, rollDice, type Tile } from './dice';
import { inBounds, moveTile, samePos, scatterOnGrid, type Pos } from './board';

export interface GameState {
  /** Changes on every roll; used to restart the solver and reset per-roll UI. */
  rollKey: string;
  /** Seeds the order dice tumble out of the cup. */
  scatterSeed: number;
  tiles: Tile[];
  /** The cell each die is in. Dice are always on the board. */
  positions: Pos[];
  /** Where each die landed when rolled; "Reset" puts them back here. */
  landed: Pos[];
  /** How crooked each die landed, in degrees. It straightens once moved. */
  tilt: number[];
}

export type GameAction =
  | { type: 'roll' }
  /** Move a die to a cell; a die already there swaps into the mover's old cell. */
  | { type: 'move'; id: number; to: Pos }
  | { type: 'reset' };

export function newGame(rng: () => number = Math.random): GameState {
  const tiles = rollDice(rng);
  const landed = scatterOnGrid(tiles.length, rng);
  return {
    rollKey: `${Date.now()}-${tiles.map((t) => t.letter).join('')}`,
    scatterSeed: Math.floor(rng() * 2 ** 31),
    tiles,
    positions: landed,
    landed,
    tilt: tiles.map(() => rng() * 44 - 22),
  };
}

/** A die keeps its landing tilt until it is moved off the cell it landed on. */
export const dieTilt = (state: GameState, id: number) =>
  samePos(state.positions[id], state.landed[id]) ? state.tilt[id] : 0;

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'roll':
      return newGame();
    case 'move':
      return { ...state, positions: moveTile(state.positions, action.id, action.to) as Pos[] };
    case 'reset':
      return { ...state, positions: state.landed };
  }
}

const STORAGE_KEY = 'q-less:game:v3';

export function saveGame(state: GameState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or unavailable — the game still works, it just won't resume */
  }
}

const isCellList = (v: unknown): v is Pos[] => {
  if (!Array.isArray(v) || v.length !== DICE.length) return false;
  if (!v.every((p) => p && Number.isInteger(p.r) && Number.isInteger(p.c) && inBounds(p))) return false;
  return new Set(v.map((p: Pos) => `${p.r},${p.c}`)).size === v.length; // one die per cell
};

/** Restore a saved game, rejecting anything that doesn't look like a real one. */
export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as GameState;
    const ok =
      typeof s.rollKey === 'string' &&
      typeof s.scatterSeed === 'number' &&
      Array.isArray(s.tiles) &&
      s.tiles.length === DICE.length &&
      s.tiles.every((t, i) => t.id === i && DICE[i].includes(t.letter)) &&
      isCellList(s.positions) &&
      isCellList(s.landed) &&
      Array.isArray(s.tilt) &&
      s.tilt.length === DICE.length &&
      s.tilt.every((n) => typeof n === 'number' && Number.isFinite(n));
    return ok ? s : null;
  } catch {
    return null;
  }
}
