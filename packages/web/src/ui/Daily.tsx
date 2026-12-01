import { SIM_VERSION, score } from "@bgp-tycoon/sim";
import { useEffect, useState } from "preact/hooks";
import { fetchLeaderboard, nicknameError, NICKNAME_MAX, submitRun, type FetchLike, type Leaderboard as Board, type SubmitResult } from "../api.ts";
import { money } from "../format.ts";
import { snapshot } from "../store.ts";

export const NICKNAME_KEY = "bgp-tycoon:nickname";

export interface LeaderboardProps {
  date: string;
  /** Row to highlight: the player's own nickname. */
  highlight?: string;
  fetchFn?: FetchLike;
}

/** One day's leaderboard, best score per nickname. */
export function Leaderboard({ date, highlight, fetchFn = fetch }: LeaderboardProps) {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setBoard(null);
    setError(null);
    fetchLeaderboard(date, fetchFn).then(
      (b) => live && setBoard(b),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [date, fetchFn]);
  return (
    <div class="leaderboard">
      <h3>Leaderboard {date}</h3>
      {error && <p class="error">{error}</p>}
      {!error && !board && <p class="dim">Loading…</p>}
      {board && board.entries.length === 0 && <p class="dim">No runs yet.</p>}
      {board && board.entries.length > 0 && (
        <table>
          <tbody>
            {board.entries.map((e) => (
              <tr key={e.nickname} class={e.nickname === highlight ? "me" : undefined}>
                <td>{e.rank}</td>
                <td>{e.nickname}</td>
                <td>{money(e.score)}</td>
                <td class="dim">{e.endReason === "bankrupt" ? "bankrupt" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export interface DailySubmitProps {
  date: string;
  fetchFn?: FetchLike;
}

/** End-screen form of a daily run: nickname, Submit, then the server's score and rank and the leaderboard. */
export function DailySubmit({ date, fetchFn = fetch }: DailySubmitProps) {
  const [nickname, setNickname] = useState(() => localStorage.getItem(NICKNAME_KEY) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const invalid = nicknameError(nickname);
  const submit = async (e: Event) => {
    e.preventDefault();
    const snap = snapshot.peek();
    if (invalid || busy || !snap) return;
    const name = nickname.trim();
    localStorage.setItem(NICKNAME_KEY, name);
    setBusy(true);
    setError(null);
    try {
      const r = await submitRun({ nickname: name, seed: snap.state.seed, simVersion: SIM_VERSION, actions: snap.log, claimedScore: score(snap.state) }, fetchFn);
      setResult(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  if (result)
    return (
      <div class="daily-result">
        <p class="submitted">
          Score {money(result.score)} · {result.rank === null ? "outside the top 100" : `rank ${result.rank}`}
        </p>
        <Leaderboard date={result.date} highlight={nickname.trim()} fetchFn={fetchFn} />
      </div>
    );
  return (
    <form class="daily-submit" onSubmit={submit}>
      <h3>Daily challenge {date}</h3>
      <label>
        Nickname
        <input value={nickname} maxLength={NICKNAME_MAX * 2} spellcheck={false} onInput={(e) => setNickname(e.currentTarget.value)} />
      </label>
      {nickname !== "" && invalid && <p class="error invalid">{invalid}</p>}
      {error && <p class="error">{error}</p>}
      <button type="submit" disabled={invalid !== null || busy}>
        {busy ? "Submitting…" : "Submit"}
      </button>
    </form>
  );
}
