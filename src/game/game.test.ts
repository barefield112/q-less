import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DICE, canSpellWithDice, rollDice, type Tile } from './dice';
import {
  emptyPositions,
  isConnected,
  moveTile,
  positionsFromSolution,
  validate,
  type Positions,
} from './board';
import { solve } from './solver';

const words = readFileSync(new URL('../../public/words.txt', import.meta.url), 'utf8')
  .split('\n')
  .filter(Boolean);
const dict = new Set(words);

/** Lay out a puzzle from ASCII art. Returns tiles + positions using the letters drawn. */
function layout(rows: string[]): { tiles: Tile[]; positions: Positions } {
  const tiles: Tile[] = [];
  const positions: Positions = [];
  rows.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      if (ch === '.') return;
      tiles.push({ id: tiles.length, letter: ch });
      positions.push({ r, c });
    }),
  );
  return { tiles, positions };
}

describe('dice', () => {
  it('has 12 six-sided dice and no Q', () => {
    expect(DICE).toHaveLength(12);
    DICE.forEach((d) => expect(d).toMatch(/^[A-PR-Z]{6}$/));
  });

  it('rolls one face from each die', () => {
    const tiles = rollDice(() => 0);
    expect(tiles.map((t) => t.letter).join('')).toBe('MVHDRXWCCOAA');
    tiles.forEach((t, i) => expect(DICE[i]).toContain(t.letter));
  });

  it('checks whether a word can be spelled with distinct dice', () => {
    expect(canSpellWithDice('cat')).toBe(true);
    expect(canSpellWithDice('queen')).toBe(false); // no Q
    expect(canSpellWithDice('zzz')).toBe(false); // only one die has Z
    expect(canSpellWithDice('eee')).toBe(true); // dice 2, 11 and 12
    expect(canSpellWithDice('eeee')).toBe(false); // only three dice have E
  });
});

describe('moving tiles', () => {
  it('moves, swaps, and returns to tray', () => {
    let p = emptyPositions(3);
    p = moveTile(p, 0, { r: 1, c: 1 });
    p = moveTile(p, 1, { r: 1, c: 2 });
    expect(p).toEqual([{ r: 1, c: 1 }, { r: 1, c: 2 }, null]);
    p = moveTile(p, 0, { r: 1, c: 2 }); // swap two board tiles
    expect(p).toEqual([{ r: 1, c: 2 }, { r: 1, c: 1 }, null]);
    p = moveTile(p, 2, { r: 1, c: 1 }); // tray tile onto board tile: occupant goes to tray
    expect(p).toEqual([{ r: 1, c: 2 }, null, { r: 1, c: 1 }]);
    p = moveTile(p, 0, null);
    expect(p[0]).toBeNull();
    expect(moveTile(p, 1, { r: -1, c: 0 })).toBe(p); // off board is ignored
  });
});

describe('validation', () => {
  it('accepts a connected crossword using every tile', () => {
    const { tiles, positions } = layout([
      'CAT..',
      '..O..',
      '..WEB',
    ]);
    const v = validate(tiles, positions, dict);
    expect(v.runs.map((r) => r.text).sort()).toEqual(['CAT', 'TOW', 'WEB']);
    expect(v.solved).toBe(true);
  });

  it('rejects two-letter runs and non-words', () => {
    const { tiles, positions } = layout([
      'CAT',
      'XO.',
    ]);
    const v = validate(tiles, positions, dict);
    const byText = Object.fromEntries(v.runs.map((r) => [r.text, r.problem]));
    expect(byText).toMatchObject({ CAT: undefined, XO: 'too-short', CX: 'too-short', AO: 'too-short' });
    expect(v.solved).toBe(false);
    expect(v.tileStatus).toEqual(['invalid', 'invalid', 'valid', 'invalid', 'invalid']);
  });

  it('flags words that are not in the dictionary', () => {
    const { tiles, positions } = layout(['XZT']);
    expect(validate(tiles, positions, dict).runs[0].problem).toBe('not-a-word');
  });

  it('requires one connected group and all tiles placed', () => {
    const { tiles, positions } = layout(['CAT.DOG']);
    expect(isConnected(positions)).toBe(false);
    expect(validate(tiles, positions, dict).solved).toBe(false);

    const one = layout(['CAT']);
    const withTray = { tiles: [...one.tiles, { id: 3, letter: 'S' }], positions: [...one.positions, null] };
    expect(validate(withTray.tiles, withTray.positions, dict).solved).toBe(false);
  });
});

describe('solver', () => {
  it('solves a roll and the solution passes validation', () => {
    const tiles = rollDice(() => 0.5);
    const result = solve(tiles.map((t) => t.letter), words, { timeLimitMs: 10_000 });
    expect(result.status).toBe('solved');
    const positions = positionsFromSolution(tiles, result.cells!);
    expect(positions).not.toBeNull();
    expect(validate(tiles, positions!, dict).solved).toBe(true);
  });

  it('every solution it finds over many rolls is a genuine solve', () => {
    let seed = 7;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 15; i++) {
      const tiles = rollDice(rng);
      const result = solve(tiles.map((t) => t.letter), words, { timeLimitMs: 5_000 });
      if (result.status !== 'solved') continue;
      const positions = positionsFromSolution(tiles, result.cells!)!;
      expect(validate(tiles, positions, dict).solved, tiles.map((t) => t.letter).join('')).toBe(true);
    }
  }, 120_000);

  it('reports when nothing can be built', () => {
    const result = solve('BCDFGHJKLMNP'.split(''), words, { timeLimitMs: 5_000 });
    expect(result.status).toBe('exhausted');
  });
});
