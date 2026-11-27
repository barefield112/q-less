import { useEffect, useState } from 'react';
import type { SolveResult } from './solver';
import type { SolveRequest, SolveResponse } from './solver.worker';

export type SolverState =
  | { status: 'solving' }
  | { status: 'error'; error: string }
  | { status: 'done'; result: SolveResult };

/**
 * Solves each roll in a background worker so the UI never blocks.
 * A fresh worker is started per roll and killed when the roll changes,
 * so a slow search never delays the next one.
 */
export function useSolver(rollKey: string, letters: string[]): SolverState {
  const [state, setState] = useState<SolverState>({ status: 'solving' });

  useEffect(() => {
    setState({ status: 'solving' });
    const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<SolveResponse>) => {
      setState(e.data.ok ? { status: 'done', result: e.data.result } : { status: 'error', error: e.data.error });
      worker.terminate();
    };
    worker.onerror = (e) => setState({ status: 'error', error: e.message });
    worker.postMessage({ requestId: 0, letters } satisfies SolveRequest);
    return () => worker.terminate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-solve only on a new roll
  }, [rollKey]);

  return state;
}
