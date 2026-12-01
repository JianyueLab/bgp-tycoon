import type { ActionLogEntry } from "@bgp-tycoon/sim";

/** `GET /daily`. */
export interface Daily {
  date: string;
  seed: string;
  simVersion: string;
}

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  score: number;
  endReason: string;
  submittedAt: number;
}

/** `GET /leaderboard`. */
export interface Leaderboard {
  date: string;
  simVersion: string;
  entries: LeaderboardEntry[];
}

/** Body of `POST /runs`. */
export interface SubmitRun {
  nickname: string;
  seed: string;
  simVersion: string;
  actions: ActionLogEntry[];
  claimedScore: number;
}

/** `POST /runs` success; `rank` is null outside the top 100. */
export interface SubmitResult {
  date: string;
  simVersion: string;
  score: number;
  hash: string;
  endReason: string;
  rank: number | null;
}

/** A failed request; `code` is the server's error code, or `network` / `bad_response`. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const NICKNAME_RE = /^[\p{L}\p{N} ._-]+$/u;
export const NICKNAME_MAX = 24;

/** Same rule as the server: 1–24 letters, digits, spaces or `-_.` after trimming. Returns the problem, or null. */
export function nicknameError(nickname: string): string | null {
  const n = nickname.trim();
  if (n === "") return "Enter a nickname.";
  if ([...n].length > NICKNAME_MAX) return `At most ${NICKNAME_MAX} characters.`;
  if (!NICKNAME_RE.test(n)) return "Only letters, digits, spaces and - _ . are allowed.";
  return null;
}

async function call<T>(fetchFn: FetchLike, path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchFn(path, init);
  } catch {
    throw new ApiError("network", "Could not reach the server.");
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ApiError("bad_response", `Server answered ${res.status} without JSON.`);
  }
  if (!res.ok) {
    const e = typeof body === "object" && body !== null && "error" in body ? body.error : null;
    const code = typeof e === "object" && e !== null && "code" in e && typeof e.code === "string" ? e.code : "http";
    const message = typeof e === "object" && e !== null && "message" in e && typeof e.message === "string" ? e.message : `Server answered ${res.status}.`;
    throw new ApiError(code, message);
  }
  return body as T;
}

export function fetchDaily(fetchFn: FetchLike = fetch): Promise<Daily> {
  return call(fetchFn, "/daily");
}

export function fetchLeaderboard(date: string, fetchFn: FetchLike = fetch): Promise<Leaderboard> {
  return call(fetchFn, `/leaderboard?date=${encodeURIComponent(date)}`);
}

export function submitRun(run: SubmitRun, fetchFn: FetchLike = fetch): Promise<SubmitResult> {
  return call(fetchFn, "/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(run) });
}
