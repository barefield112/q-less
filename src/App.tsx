import { useEffect, useMemo, useReducer, useState } from 'react';
import { samePos, validate, type Validation } from './game/board';
import { loadDictionary } from './game/dictionary';
import { gameReducer, loadGame, newGame, saveGame } from './game/state';
import { useSolver, type SolverState } from './game/useSolver';
import { PHASE_MS, Table, type RollPhase } from './components/Table';

export default function App() {
  const [saved] = useState(loadGame);
  const [game, dispatch] = useReducer(gameReducer, undefined, () => saved ?? newGame());
  // A brand-new game opens with the dice being shaken and poured out of the cup.
  const [phase, setPhase] = useState<RollPhase>(saved ? 'idle' : 'shaking');
  const [dict, setDict] = useState<Set<string> | null>(null);
  const [dictError, setDictError] = useState<string | null>(null);
  const [hintCount, setHintCount] = useState(0);
  const [prevRoll, setPrevRoll] = useState(game.rollKey);
  if (prevRoll !== game.rollKey) {
    setPrevRoll(game.rollKey);
    setHintCount(0);
  }

  useEffect(() => saveGame(game), [game]);
  useEffect(() => {
    loadDictionary().then(setDict, (e) => setDictError(String(e)));
  }, []);

  // Roll sequence: sweep dice into the cup → shake → tip → pour → play.
  useEffect(() => {
    if (phase === 'idle') return;
    const timer = setTimeout(() => {
      if (phase === 'collecting') {
        dispatch({ type: 'roll' });
        setPhase('shaking');
      } else if (phase === 'shaking') setPhase('tipping');
      else if (phase === 'tipping') setPhase('pouring');
      else setPhase('idle');
    }, PHASE_MS[phase]);
    return () => clearTimeout(timer);
  }, [phase]);

  const { tiles, positions, landed } = game;
  const letters = useMemo(() => tiles.map((t) => t.letter), [tiles]);
  const solver = useSolver(game.rollKey, letters);
  const validation = useMemo(() => validate(tiles, positions, dict), [tiles, positions, dict]);
  const solution = solver.status === 'done' && solver.result.status === 'solved' ? solver.result : null;
  const idle = phase === 'idle';
  const untouched = positions.every((p, id) => samePos(p, landed[id]));

  return (
    <div className="rail">
      <div className="felt">
        <header className="hud top">
          <h1>Q-Less</h1>
          <div className="buttons">
            <button
              className="chip"
              onClick={() => setHintCount((n) => n + 1)}
              disabled={!idle || !solution?.words || hintCount >= solution.words.length}
            >
              Hint
            </button>
            <button
              className="chip"
              onClick={() => dispatch({ type: 'reset' })}
              disabled={!idle || untouched}
              title="Put every die back where it landed"
            >
              Reset
            </button>
            <button className="chip primary" onClick={() => setPhase('collecting')} disabled={!idle}>
              New roll
            </button>
          </div>
          <SolverStatus solver={solver} rolling={!idle} />
          {hintCount > 0 && solution?.words && (
            <div className="hint">Hint — words in one solution: {solution.words.slice(0, hintCount).join(', ')}</div>
          )}
        </header>

        <Table game={game} tileStatus={validation.tileStatus} phase={phase} solved={validation.solved} dispatch={dispatch} />

        <footer className="hud bottom">
          {validation.solved && idle && (
            <div className="win" role="status">
              <div className="win-title">Solved!</div>
              <div>All 12 dice in play.</div>
              <button className="chip primary" onClick={() => setPhase('collecting')}>
                Roll again
              </button>
            </div>
          )}
          <WordList validation={validation} dictError={dictError} />
        </footer>

      </div>
    </div>
  );
}

function SolverStatus({ solver, rolling }: { solver: SolverState; rolling: boolean }) {
  let text: string;
  let tone: 'pending' | 'good' | 'bad';
  if (rolling) {
    text = 'Rolling…';
    tone = 'pending';
  } else if (solver.status === 'solving') {
    text = 'Checking roll…';
    tone = 'pending';
  } else if (solver.status === 'error') {
    text = 'Solver error';
    tone = 'bad';
  } else if (solver.result.status === 'solved') {
    text = 'Solvable';
    tone = 'good';
  } else {
    text = solver.result.status === 'timeout' ? 'No solution found in time — reroll?' : 'No solution found — reroll';
    tone = 'bad';
  }
  return (
    <div className={`solver ${tone}`} title={solver.status === 'error' ? solver.error : undefined}>
      <span className="dot" />
      {text}
    </div>
  );
}

function WordList({ validation, dictError }: { validation: Validation; dictError: string | null }) {
  const { runs, issues, solved } = validation;
  // The word chips already show bad words, so only list the other problems here.
  const notes = issues.filter((m) => !m.startsWith('"'));
  return (
    <div className="words" aria-live="polite">
      {runs.length === 0 && <span className="count">Drag dice together to make words</span>}
      {runs.map((run, i) => (
        <span key={i} className={`word ${run.valid ? 'valid' : 'invalid'}`} title={run.problem}>
          {run.text}
        </span>
      ))}
      {dictError && <span className="note">{dictError}</span>}
      {!solved && runs.length > 0 && notes.length > 0 && <span className="note">{notes.join(' · ')}</span>}
    </div>
  );
}
