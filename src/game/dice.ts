/**
 * The 12 Q-Less dice. Each string lists the six faces of one die.
 * There is no Q on any die — hence the name.
 */
export const DICE: readonly string[] = [
  'MMLLBY',
  'VEGKPP',
  'HHNNRR',
  'DFRLLW',
  'RRDLGG',
  'XKBSZN',
  'WHHTTP',
  'CCBTJD',
  'CCMTTS',
  'OIINNY',
  'AEIOUU',
  'AAEEOO',
];

export interface Tile {
  /** Stable id for the roll; equals the index of the die that produced it. */
  id: number;
  letter: string;
}

/** Roll every die once. `rng` must return a float in [0, 1). */
export function rollDice(rng: () => number = Math.random): Tile[] {
  return DICE.map((faces, id) => ({
    id,
    letter: faces[Math.floor(rng() * faces.length)],
  }));
}

/**
 * Can `word` be spelled using each die at most once?
 * Bipartite matching (Kuhn's algorithm) between the word's letters and the dice.
 * Used to shrink the dictionary to words that could ever appear in a game.
 */
export function canSpellWithDice(word: string, dice: readonly string[] = DICE): boolean {
  const letters = word.toUpperCase();
  if (letters.length > dice.length) return false;
  const dieOwner: number[] = new Array(dice.length).fill(-1); // die -> letter index

  const tryAssign = (li: number, seen: boolean[]): boolean => {
    for (let d = 0; d < dice.length; d++) {
      if (seen[d] || !dice[d].includes(letters[li])) continue;
      seen[d] = true;
      if (dieOwner[d] === -1 || tryAssign(dieOwner[d], seen)) {
        dieOwner[d] = li;
        return true;
      }
    }
    return false;
  };

  for (let li = 0; li < letters.length; li++) {
    if (!tryAssign(li, new Array(dice.length).fill(false))) return false;
  }
  return true;
}
