/** @jsxImportSource preact */
import { useState } from "preact/hooks";
import { loadSave, readSave, type SaveData } from "../save.ts";
import { newGame } from "../store.ts";

/** 8 random base36 characters. */
export function randomSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

export interface StartProps {
  /** Resumes a save; integration passes `saver.continueGame` so UI state is restored too. */
  onContinue?: (save: SaveData) => void;
}

export function Start({ onContinue = (s) => loadSave(s) }: StartProps = {}) {
  const [found] = useState(() => readSave());
  const [seed, setSeed] = useState(randomSeed);
  const start = (e: Event) => {
    e.preventDefault();
    const s = seed.trim();
    if (s !== "") newGame(s);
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
        <button type="button" disabled>
          Daily challenge
        </button>
        <p class="dim">Leaderboard arrives with the server</p>
      </section>
    </main>
  );
}
