import { useState } from "preact/hooks";
import { newGame } from "../store.ts";

/** 8 random base36 characters. */
export function randomSeed(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

export function Start() {
  const [seed, setSeed] = useState(randomSeed);
  const start = (e: Event) => {
    e.preventDefault();
    const s = seed.trim();
    if (s !== "") newGame(s);
  };
  return (
    <main class="start">
      <h1>BGP TYCOON</h1>
      <form onSubmit={start}>
        <h2>New game</h2>
        <label>
          Seed
          <input value={seed} onInput={(e) => setSeed(e.currentTarget.value)} maxLength={32} spellcheck={false} />
        </label>
        <button type="submit" disabled={seed.trim() === ""}>
          Start
        </button>
      </form>
    </main>
  );
}
