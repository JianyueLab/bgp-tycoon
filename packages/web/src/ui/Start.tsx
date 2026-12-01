import { SIM_VERSION } from "@bgp-tycoon/sim";
import { useState } from "preact/hooks";
import { fetchDaily, type FetchLike } from "../api.ts";
import { loadSave, readSave, type SaveData } from "../save.ts";
import { Leaderboard } from "./Daily.tsx";
import { startNewGame } from "./uiState.ts";

/** 8 random base36 characters. */
export function randomSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

export interface StartProps {
  /** Resumes a save; integration passes `saver.continueGame` so UI state is restored too. */
  onContinue?: (save: SaveData) => void;
  /** Tests inject a fake; defaults to the global `fetch`. */
  fetchFn?: FetchLike;
}

export function Start({ onContinue = (s) => loadSave(s), fetchFn = fetch }: StartProps = {}) {
  const [found] = useState(() => readSave());
  const [seed, setSeed] = useState(randomSeed);
  const start = (e: Event) => {
    e.preventDefault();
    const s = seed.trim();
    if (s !== "") startNewGame(s);
  };
  const [busy, setBusy] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const [boardDate, setBoardDate] = useState<string | null>(null);
  /** Fetch today's daily; the server's sim must match ours or its seed would replay differently. */
  const withDaily = async (then: (date: string, seed: string) => void) => {
    setBusy(true);
    setDailyError(null);
    try {
      const d = await fetchDaily(fetchFn);
      if (d.simVersion !== SIM_VERSION) setDailyError(`The server runs sim version ${d.simVersion}, this page ${SIM_VERSION}. Reload the page.`);
      else then(d.date, d.seed);
    } catch (err) {
      setDailyError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const save = found.save;
  return (
    <main class="start">
      <h1>BGP TYCOON</h1>
      {found.discarded && <p class="dim notice-line">An old save from a previous version was discarded.</p>}
      {save && (
        <section>
          <h2>Continue</h2>
          <p class="dim">
            Seed {save.seed} · tick {save.state.tick}
            {save.daily && ` · daily ${save.daily}`}
          </p>
          <button type="button" onClick={() => onContinue(save)}>
            Continue
          </button>
        </section>
      )}
      <form onSubmit={start}>
        <h2>New free play</h2>
        <label>
          Seed
          <input value={seed} onInput={(e) => setSeed(e.currentTarget.value)} maxLength={32} spellcheck={false} />
        </label>
        <button type="submit" disabled={seed.trim() === ""}>
          Start
        </button>
      </form>
      <section>
        <h2>Daily challenge</h2>
        <p class="dim">Everyone plays today's seed. Submit your run for the leaderboard.</p>
        <button type="button" disabled={busy} onClick={() => void withDaily((date, s) => startNewGame(s, date))}>
          Daily challenge
        </button>
        <button type="button" class="secondary" disabled={busy} onClick={() => void withDaily((date) => setBoardDate(date))}>
          Leaderboard
        </button>
        {dailyError && <p class="error">{dailyError}</p>}
        {boardDate && <Leaderboard date={boardDate} fetchFn={fetchFn} />}
      </section>
    </main>
  );
}
