import { describe, expect, it } from 'vitest';
import { BOARD_SIZE, findRuns, buildGrid, inBounds, scatterOnGrid } from './board';
import { computeLayout, mulberry32 } from './layout';
import { dieTilt, gameReducer, newGame } from './state';

describe('table layout', () => {
  it.each([
    [1480, 600],
    [360, 560],
    [800, 1000],
    [0, 0],
  ])('fits the grid on a %ix%i table', (w, h) => {
    const layout = computeLayout(w, h);
    expect(layout.gridSize).toBe(layout.cell * BOARD_SIZE);
    if (w > 300 && h > 300) {
      expect(layout.gridLeft).toBeGreaterThanOrEqual(0);
      expect(layout.gridTop).toBeGreaterThanOrEqual(0);
      expect(layout.gridLeft + layout.gridSize).toBeLessThanOrEqual(w);
      expect(layout.gridTop + layout.gridSize).toBeLessThanOrEqual(h);
    }
  });
});

describe('rolling onto the grid', () => {
  it('lands every die on its own cell with no two dice touching', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const cells = scatterOnGrid(12, mulberry32(seed));
      expect(cells).toHaveLength(12);
      expect(new Set(cells.map((p) => `${p.r},${p.c}`)).size).toBe(12);
      cells.forEach((p) => expect(inBounds(p)).toBe(true));
      for (const a of cells) {
        for (const b of cells) {
          if (a === b) continue;
          // Never side by side, so a fresh roll spells nothing.
          expect(Math.abs(a.r - b.r) + Math.abs(a.c - b.c)).toBeGreaterThan(1);
        }
      }
    }
  });

  it('starts a new game with every die on the board and no words formed', () => {
    const game = newGame(mulberry32(3));
    expect(game.positions).toEqual(game.landed);
    expect(findRuns(buildGrid(game.positions), game.tiles, null)).toEqual([]);
  });
});

describe('moving dice', () => {
  it('moves, swaps, straightens moved dice, and resets to where they landed', () => {
    let s = newGame(mulberry32(9));
    const landed0 = s.landed[0];
    expect(dieTilt(s, 0)).toBe(s.tilt[0]);

    // Move die 0 to an empty corner cell (no die lands in all four corners at once).
    const empty = [{ r: 0, c: 0 }, { r: 0, c: 11 }, { r: 11, c: 0 }, { r: 11, c: 11 }].find(
      (p) => !s.positions.some((q) => q.r === p.r && q.c === p.c),
    )!;
    s = gameReducer(s, { type: 'move', id: 0, to: empty });
    expect(s.positions[0]).toEqual(empty);
    expect(dieTilt(s, 0)).toBe(0); // moved dice sit square

    // Dropping die 1 onto die 0 swaps them.
    const one = s.positions[1];
    s = gameReducer(s, { type: 'move', id: 1, to: empty });
    expect(s.positions[1]).toEqual(empty);
    expect(s.positions[0]).toEqual(one);

    s = gameReducer(s, { type: 'reset' });
    expect(s.positions).toEqual(s.landed);
    expect(s.positions[0]).toEqual(landed0);
  });
});
