/// <reference lib="webworker" />
import { loadWordList } from './dictionary';
import { BOARD_SIZE } from './board';
import { solve, type SolveResult } from './solver';

export interface SolveRequest {
  requestId: number;
  letters: string[];
}

export type SolveResponse = { requestId: number } & (
  | { ok: true; result: SolveResult }
  | { ok: false; error: string }
);

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const words = loadWordList();

ctx.onmessage = async (e: MessageEvent<SolveRequest>) => {
  const { requestId, letters } = e.data;
  try {
    const result = solve(letters, await words, { timeLimitMs: 10_000, maxSize: BOARD_SIZE });
    ctx.postMessage({ requestId, ok: true, result } satisfies SolveResponse);
  } catch (err) {
    ctx.postMessage({ requestId, ok: false, error: String(err) } satisfies SolveResponse);
  }
};
