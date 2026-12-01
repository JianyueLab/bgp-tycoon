export interface ReplayInput {
  seed: string;
  actions: unknown[];
  simVersion: string;
}

export type WorkerResult =
  | { ok: true; score: number; hash: string; endReason: string; ended: boolean }
  | { ok: false; code: "invalid_action" | "version_mismatch"; message: string };

export type ReplayResult = WorkerResult | { ok: false; code: "timeout"; message: string };

const WORKER_URL = new URL("./replay-worker.ts", import.meta.url).href;

/** Replay a run in a fresh worker; the worker is terminated if it takes longer than `timeoutMs`. */
export function replayInWorker(input: ReplayInput, timeoutMs: number): Promise<ReplayResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER_URL);
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ ok: false, code: "timeout", message: `Replay took longer than ${timeoutMs} ms` });
    }, timeoutMs);
    worker.onmessage = (e: MessageEvent<WorkerResult>) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      clearTimeout(timer);
      worker.terminate();
      reject(new Error(`Replay worker failed: ${e.message}`));
    };
    worker.postMessage(input);
  });
}
