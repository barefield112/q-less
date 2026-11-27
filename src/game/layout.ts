import { BOARD_SIZE } from './board';

/**
 * Geometry of the play area ("table"): where the grid sits and how big a
 * cell (and therefore a die) is. All values are in CSS pixels, relative to
 * the play area's top-left corner.
 */
export interface TableLayout {
  width: number;
  height: number;
  cell: number;
  gridLeft: number;
  gridTop: number;
  gridSize: number;
}

export const MAX_CELL = 64;
export const MIN_CELL = 18;
/** Felt kept clear around the grid for its stitched border. */
const EDGE_PAD = 16;

/** The largest grid that fits the table, centred. */
export function computeLayout(width: number, height: number, n = BOARD_SIZE): TableLayout {
  const fit = Math.floor(Math.min(width - 2 * EDGE_PAD, height - 2 * EDGE_PAD) / n);
  const cell = Math.max(MIN_CELL, Math.min(MAX_CELL, fit));
  const gridSize = cell * n;
  return {
    width,
    height,
    cell,
    gridSize,
    gridLeft: Math.round((width - gridSize) / 2),
    gridTop: Math.round((height - gridSize) / 2),
  };
}

/** Small deterministic PRNG so a roll's animation is stable across re-renders. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
