/**
 * Builds public/words.txt: every word from the `word-list` package that is
 * 3–12 letters long and can actually be spelled with the 12 Q-Less dice.
 * Run with: npm run build:dict
 */
import { readFileSync, writeFileSync } from 'node:fs';
import wordListPath from 'word-list';
import { canSpellWithDice } from '../src/game/dice.ts';

const words = readFileSync(wordListPath, 'utf8')
  .split('\n')
  .map((w) => w.trim())
  .filter((w) => /^[a-z]{3,12}$/.test(w))
  .filter((w) => canSpellWithDice(w))
  .map((w) => w.toUpperCase());

writeFileSync(new URL('../public/words.txt', import.meta.url), words.join('\n') + '\n');
console.log(`Wrote ${words.length} words to public/words.txt`);
