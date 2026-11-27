# Q-Less

A browser version of Q-Less, the single-player word puzzle: roll 12 letter dice and arrange
**all 12** into connected, crossword-style words (3+ letters, no proper nouns, no time limit).

**Play:** https://barefield112.github.io/q-less/

- Dice tumble out of a cup onto a 12×12 board on a felt card table.
- Drag dice (or tap one, then tap a cell) to move them; drop a die on another to swap.
- Words are checked live against a ~150,000-word dictionary; a background solver tells you
  whether the roll can be solved and can give hints.

## Development

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # game logic tests
npm run build      # production build in dist/
npm run build:dict # rebuild public/words.txt from the word-list package
```

Add `?slowmo=5` to the URL to watch the roll animation in slow motion.
