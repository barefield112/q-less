import type { Tile } from './dice';

export const BOARD_SIZE = 12;
export const MIN_WORD_LENGTH = 3;

export interface Pos {
  r: number;
  c: number;
}

/** positions[tileId] is the tile's board cell, or null when it is in the tray. */
export type Positions = (Pos | null)[];

/** grid[r][c] holds the id of the tile in that cell, or null. */
export type Grid = (number | null)[][];

export interface Dictionary {
  has(word: string): boolean;
}

export type Direction = 'across' | 'down';

export interface WordRun {
  text: string;
  cells: Pos[];
  dir: Direction;
  valid: boolean;
  /** Why the run is invalid: too short, or not in the dictionary. */
  problem?: 'too-short' | 'not-a-word';
}

export type CellStatus = 'valid' | 'invalid' | 'neutral';

export interface Validation {
  runs: WordRun[];
  placedCount: number;
  allPlaced: boolean;
  connected: boolean;
  /** Per-tile highlight: invalid if in any bad run, valid if only in good runs. */
  tileStatus: CellStatus[];
  /** True when the roll is solved: all tiles used, connected, every run a word. */
  solved: boolean;
  issues: string[];
}

export const emptyPositions = (count: number): Positions => new Array(count).fill(null);

export const samePos = (a: Pos | null, b: Pos | null) =>
  a === b || (!!a && !!b && a.r === b.r && a.c === b.c);

export const inBounds = ({ r, c }: Pos, size = BOARD_SIZE) =>
  r >= 0 && c >= 0 && r < size && c < size;

export function buildGrid(positions: Positions, size = BOARD_SIZE): Grid {
  const grid: Grid = Array.from({ length: size }, () => new Array(size).fill(null));
  positions.forEach((p, id) => {
    if (p) grid[p.r][p.c] = id;
  });
  return grid;
}

export function tileAt(positions: Positions, pos: Pos): number | null {
  const id = positions.findIndex((p) => samePos(p, pos));
  return id === -1 ? null : id;
}

/**
 * Where freshly rolled dice land: random cells bunched toward the middle of
 * the board (as if dumped from a cup), with no two dice touching — not even
 * diagonally — so a fresh roll never spells anything by accident. If the
 * dice can't be kept that far apart, diagonal contact is allowed; orthogonal
 * contact never is.
 */
export function scatterOnGrid(count: number, rng: () => number, size = BOARD_SIZE): Pos[] {
  const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const mid = (size - 1) / 2;
  const spread = size / 4.2;
  const clampCell = (v: number) => Math.min(size - 1, Math.max(0, Math.round(v)));

  for (const strict of [true, false]) {
    const cells: Pos[] = [];
    const clashes = (p: Pos) =>
      cells.some((q) => {
        const dr = Math.abs(p.r - q.r);
        const dc = Math.abs(p.c - q.c);
        return strict ? Math.max(dr, dc) < 2 : dr + dc < 2;
      });

    for (let i = 0; i < count; i++) {
      let found: Pos | null = null;
      for (let attempt = 0; attempt < 400 && !found; attempt++) {
        const p = { r: clampCell(mid + normal() * spread), c: clampCell(mid + normal() * spread) };
        if (!clashes(p)) found = p;
      }
      if (!found) {
        const free: Pos[] = [];
        for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!clashes({ r, c })) free.push({ r, c });
        if (free.length) found = free[Math.floor(rng() * free.length)];
      }
      if (!found) break;
      cells.push(found);
    }
    if (cells.length === count) return cells;
  }
  throw new Error(`Cannot fit ${count} dice on a ${size}×${size} board`);
}

/**
 * Move a tile to a board cell (or to the tray when target is null).
 * If the target cell holds another tile, the two tiles swap places.
 */
export function moveTile(positions: Positions, id: number, target: Pos | null): Positions {
  const from = positions[id];
  if (samePos(from, target)) return positions;
  if (target && !inBounds(target)) return positions;
  const next = positions.slice();
  if (target) {
    const occupant = tileAt(positions, target);
    if (occupant !== null) next[occupant] = from;
  }
  next[id] = target;
  return next;
}

/**
 * Every maximal horizontal or vertical line of 2+ adjacent tiles.
 * Single tiles are not runs — a lone letter on a line is fine as long as
 * it belongs to a word in the other direction.
 */
export function findRuns(grid: Grid, tiles: Tile[], dict: Dictionary | null): WordRun[] {
  const size = grid.length;
  const runs: WordRun[] = [];

  const scan = (dir: Direction) => {
    for (let a = 0; a < size; a++) {
      let cells: Pos[] = [];
      const flush = () => {
        if (cells.length >= 2) {
          const text = cells.map(({ r, c }) => tiles[grid[r][c]!].letter).join('');
          const tooShort = text.length < MIN_WORD_LENGTH;
          const known = dict ? dict.has(text) : true;
          runs.push({
            text,
            cells,
            dir,
            valid: !tooShort && known,
            problem: tooShort ? 'too-short' : known ? undefined : 'not-a-word',
          });
        }
        cells = [];
      };
      for (let b = 0; b < size; b++) {
        const pos = dir === 'across' ? { r: a, c: b } : { r: b, c: a };
        if (grid[pos.r][pos.c] !== null) cells.push(pos);
        else flush();
      }
      flush();
    }
  };

  scan('across');
  scan('down');
  return runs;
}

/** Are all placed tiles one orthogonally-connected group? (Vacuously true for 0–1.) */
export function isConnected(positions: Positions): boolean {
  const placed = positions.filter((p): p is Pos => p !== null);
  if (placed.length <= 1) return true;
  const key = (p: Pos) => `${p.r},${p.c}`;
  const occupied = new Set(placed.map(key));
  const seen = new Set([key(placed[0])]);
  const stack = [placed[0]];
  while (stack.length) {
    const { r, c } = stack.pop()!;
    for (const n of [
      { r: r + 1, c },
      { r: r - 1, c },
      { r, c: c + 1 },
      { r, c: c - 1 },
    ]) {
      const k = key(n);
      if (occupied.has(k) && !seen.has(k)) {
        seen.add(k);
        stack.push(n);
      }
    }
  }
  return seen.size === placed.length;
}

export function validate(tiles: Tile[], positions: Positions, dict: Dictionary | null): Validation {
  const grid = buildGrid(positions);
  const runs = findRuns(grid, tiles, dict);
  const placedCount = positions.filter(Boolean).length;
  const allPlaced = placedCount === tiles.length;
  const connected = isConnected(positions);

  const tileStatus: CellStatus[] = tiles.map(() => 'neutral');
  for (const run of runs) {
    for (const { r, c } of run.cells) {
      const id = grid[r][c]!;
      if (!run.valid) tileStatus[id] = 'invalid';
      else if (tileStatus[id] === 'neutral') tileStatus[id] = 'valid';
    }
  }

  const issues: string[] = [];
  if (!dict) issues.push('Loading dictionary…');
  if (!allPlaced) {
    const off = tiles.length - placedCount;
    issues.push(`${off} ${off === 1 ? 'die' : 'dice'} still off the board`);
  }
  if (!connected) issues.push('All words must connect into one group');
  for (const run of runs) {
    if (run.problem === 'too-short') issues.push(`"${run.text}" is too short (min ${MIN_WORD_LENGTH})`);
    if (run.problem === 'not-a-word') issues.push(`"${run.text}" is not in the dictionary`);
  }

  const solved =
    !!dict && allPlaced && connected && runs.length > 0 && runs.every((r) => r.valid);

  return { runs, placedCount, allPlaced, connected, tileStatus, solved, issues };
}

/**
 * Turn solver output (letters at relative coordinates) into board positions
 * for the actual tiles, centred on the board. Duplicate letters are
 * interchangeable, so tiles are matched to cells by letter.
 */
export function positionsFromSolution(
  tiles: Tile[],
  cells: { r: number; c: number; letter: string }[],
  size = BOARD_SIZE,
): Positions | null {
  if (cells.length !== tiles.length) return null;
  const minR = Math.min(...cells.map((x) => x.r));
  const maxR = Math.max(...cells.map((x) => x.r));
  const minC = Math.min(...cells.map((x) => x.c));
  const maxC = Math.max(...cells.map((x) => x.c));
  const offR = Math.floor((size - (maxR - minR + 1)) / 2) - minR;
  const offC = Math.floor((size - (maxC - minC + 1)) / 2) - minC;

  const positions = emptyPositions(tiles.length);
  const used = new Set<number>();
  for (const cell of cells) {
    const tile = tiles.find((t) => t.letter === cell.letter && !used.has(t.id));
    if (!tile) return null;
    used.add(tile.id);
    const pos = { r: cell.r + offR, c: cell.c + offC };
    if (!inBounds(pos, size)) return null;
    positions[tile.id] = pos;
  }
  return positions;
}
