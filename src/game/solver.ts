/**
 * Q-Less solver.
 *
 * Depth-first search that builds a crossword one word at a time:
 *  1. Lay a first word across, using only rolled letters.
 *  2. Repeatedly lay a word through one or more letters already on the board,
 *     using at least one new letter, so the board stays valid after every step.
 *  3. Succeed when every rolled letter is used.
 *
 * Longer words are tried first (they use up letters fastest), board states
 * already explored are skipped, and the layout is capped at maxSize × maxSize
 * so a solution always fits on the play board.
 *
 * The search is a heuristic: a valid board that can't be built one valid word
 * at a time is never found. "exhausted" therefore means "no solution found",
 * not proof that none exists.
 */

export interface SolvedCell {
  r: number;
  c: number;
  letter: string;
}

export interface SolveResult {
  status: 'solved' | 'exhausted' | 'timeout';
  cells?: SolvedCell[];
  /** Words in the order the solver placed them. */
  words?: string[];
  nodes: number;
  ms: number;
}

export interface SolveOptions {
  timeLimitMs?: number;
  maxSize?: number;
  now?: () => number;
}

const A = 'A'.charCodeAt(0);
const W = 64; // virtual grid width/height; large enough for any maxSize ≤ 20
const ORIGIN = 32;
const STEP = [1, W] as const; // 0 = across, 1 = down

interface Candidate {
  word: string;
  codes: Uint8Array; // letter index + 1 for each position
  counts: Int8Array; // letter histogram
}

interface Move {
  start: number;
  dir: 0 | 1;
  cand: Candidate;
  newCells: number[];
}

const histogram = (word: string) => {
  const h = new Int8Array(26);
  for (let i = 0; i < word.length; i++) h[word.charCodeAt(i) - A]++;
  return h;
};

/** Letters `counts` needs beyond what `pool` has. */
const deficit = (counts: Int8Array, pool: Int8Array) => {
  let d = 0;
  for (let i = 0; i < 26; i++) if (counts[i] > pool[i]) d += counts[i] - pool[i];
  return d;
};

export function solve(
  letters: string[],
  words: Iterable<string>,
  { timeLimitMs = 8000, maxSize = 12, now = () => Date.now() }: SolveOptions = {},
): SolveResult {
  const t0 = now();
  const total = letters.length;
  const pool = histogram(letters.join(''));
  const dict = new Set<string>();

  // Candidate words: spellable from the roll plus at most 2 letters borrowed
  // from the board (a word crossing 3+ existing letters is rare enough to skip).
  const cands: Candidate[] = [];
  for (const word of words) {
    dict.add(word);
    if (word.length < 3 || word.length > Math.min(total, maxSize)) continue;
    const counts = histogram(word);
    if (deficit(counts, pool) > 2) continue;
    const codes = new Uint8Array(word.length);
    for (let i = 0; i < word.length; i++) codes[i] = word.charCodeAt(i) - A + 1;
    cands.push({ word, codes, counts });
  }
  cands.sort((a, b) => b.word.length - a.word.length);

  // For each letter, every (candidate, index) where that letter appears.
  const byLetter: { cand: Candidate; idx: number }[][] = Array.from({ length: 27 }, () => []);
  for (const cand of cands) cand.codes.forEach((code, idx) => byLetter[code].push({ cand, idx }));

  const grid = new Uint8Array(W * W);
  const remaining = Int8Array.from(pool);
  let remainingTotal = total;
  const placed: number[] = [];
  const placedWords: string[] = [];
  const visited = new Set<string>();
  let nodes = 0;
  let timedOut = false;

  const rowOf = (k: number) => Math.floor(k / W);
  const colOf = (k: number) => k % W;

  /** The full run through `cell` in direction `dir`, or '' if it is a lone tile. */
  const runThrough = (cell: number, dir: 0 | 1) => {
    const step = STEP[dir];
    let s = cell;
    while (grid[s - step]) s -= step;
    let out = '';
    for (let k = s; grid[k]; k += step) out += String.fromCharCode(grid[k] - 1 + A);
    return out.length >= 2 ? out : '';
  };

  const fitsBox = (extra: number[]) => {
    let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
    for (const k of placed.concat(extra)) {
      const r = rowOf(k), c = colOf(k);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
    return maxR - minR < maxSize && maxC - minC < maxSize;
  };

  const stateKey = () => {
    let minR = Infinity, minC = Infinity;
    for (const k of placed) {
      minR = Math.min(minR, rowOf(k));
      minC = Math.min(minC, colOf(k));
    }
    return placed
      .map((k) => `${rowOf(k) - minR}.${colOf(k) - minC}${String.fromCharCode(grid[k] - 1 + A)}`)
      .sort()
      .join(',');
  };

  /** Try laying `cand` from `start`; returns the new cells used, or null if illegal. */
  const tryPlace = (cand: Candidate, start: number, dir: 0 | 1): number[] | null => {
    const step = STEP[dir];
    const len = cand.codes.length;
    const end = start + (len - 1) * step;
    if (start < W || end >= W * (W - 1) || colOf(start) < 1 || colOf(end) > W - 2) return null;
    if (grid[start - step] || grid[end + step]) return null; // would extend into another word

    const newCells: number[] = [];
    let ok = true;
    for (let i = 0; i < len && ok; i++) {
      const k = start + i * step;
      const code = cand.codes[i];
      if (grid[k]) {
        if (grid[k] !== code) ok = false;
      } else if (remaining[code - 1] > 0) {
        remaining[code - 1]--;
        newCells.push(k);
      } else ok = false;
    }
    // Put borrowed letters back; the caller re-applies the move if it recurses.
    for (const k of newCells) remaining[cand.codes[(k - start) / step] - 1]++;
    if (!ok || newCells.length === 0 || !fitsBox(newCells)) return null;

    // Every new tile must form a valid word (or nothing) in the other direction.
    for (const k of newCells) grid[k] = cand.codes[(k - start) / step];
    const crossDir = (1 - dir) as 0 | 1;
    const crossOk = newCells.every((k) => {
      const run = runThrough(k, crossDir);
      return run === '' || (run.length >= 3 && dict.has(run));
    });
    for (const k of newCells) grid[k] = 0;
    return crossOk ? newCells : null;
  };

  const apply = (m: Move, on: boolean) => {
    const step = STEP[m.dir];
    for (const k of m.newCells) {
      const code = m.cand.codes[(k - m.start) / step];
      grid[k] = on ? code : 0;
      remaining[code - 1] += on ? -1 : 1;
    }
    remainingTotal += on ? -m.newCells.length : m.newCells.length;
    if (on) {
      placed.push(...m.newCells);
      placedWords.push(m.cand.word);
    } else {
      placed.length -= m.newCells.length;
      placedWords.pop();
    }
  };

  const search = (): boolean => {
    if (remainingTotal === 0) return true;
    if (++nodes % 256 === 0 && now() - t0 > timeLimitMs) timedOut = true;
    if (timedOut) return false;

    const key = stateKey();
    if (visited.has(key)) return false;
    visited.add(key);

    const moves: Move[] = [];
    const seen = new Set<string>();
    for (const anchor of placed) {
      const code = grid[anchor];
      for (const dir of [0, 1] as const) {
        const step = STEP[dir];
        for (const { cand, idx } of byLetter[code]) {
          // A word can only use as many board letters as its own length minus one.
          if (deficit(cand.counts, remaining) > cand.codes.length - 1) continue;
          const start = anchor - idx * step;
          const id = `${start}|${dir}|${cand.word}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const newCells = tryPlace(cand, start, dir);
          if (newCells) moves.push({ start, dir, cand, newCells });
        }
      }
    }
    moves.sort((a, b) => b.newCells.length - a.newCells.length);

    for (const m of moves) {
      apply(m, true);
      if (search()) return true;
      apply(m, false);
      if (timedOut) return false;
    }
    return false;
  };

  // First word: lay it across, using only rolled letters.
  let found = false;
  const firsts = cands.filter((c) => deficit(c.counts, pool) === 0);
  for (const cand of firsts) {
    const start = ORIGIN * W + ORIGIN;
    const newCells = Array.from(cand.codes, (_, i) => start + i);
    const m: Move = { start, dir: 0, cand, newCells };
    apply(m, true);
    if (search()) {
      found = true;
      break;
    }
    apply(m, false);
    if (timedOut) break;
  }

  const ms = now() - t0;
  if (!found) return { status: timedOut ? 'timeout' : 'exhausted', nodes, ms };

  const minR = Math.min(...placed.map(rowOf));
  const minC = Math.min(...placed.map(colOf));
  return {
    status: 'solved',
    cells: placed.map((k) => ({
      r: rowOf(k) - minR,
      c: colOf(k) - minC,
      letter: String.fromCharCode(grid[k] - 1 + A),
    })),
    words: placedWords.slice(),
    nodes,
    ms,
  };
}
