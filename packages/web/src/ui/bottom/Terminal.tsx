import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX, TargetedKeyboardEvent } from "preact";
import { query, recordOrientation, selectedRouter, view } from "../../store.ts";
import { keepKeys } from "./ConfigEditor.tsx";

interface Entry { prompt: string; command: string; output: string }

/** Commands kept for ↑/↓. */
export const TERMINAL_HISTORY = 100;

/** Terminal tab: read-only `birdc`-style commands against the selected router; ↑/↓ history, `clear`. */
export function Terminal(): JSX.Element {
  const router = selectedRouter.value;
  const hostname = view.value?.assets.routers.find((r) => r.id === router)?.hostname;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [line, setLine] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  // Position while browsing history: history.length means "the line being typed".
  const [cursor, setCursor] = useState(0);
  const [pendingLine, setPendingLine] = useState("");
  const [busy, setBusy] = useState(false);
  const out = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = out.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries]);

  if (router === null || hostname === undefined) return <div class="term term-empty">Select one of your routers to open its terminal.</div>;

  const prompt = `bird@${hostname}>`;

  const submit = async () => {
    const command = line.trim();
    setLine("");
    setPendingLine("");
    if (command !== "") {
      const next = (history[history.length - 1] === command ? history : [...history, command]).slice(-TERMINAL_HISTORY);
      setHistory(next);
      setCursor(next.length);
    } else setCursor(history.length);
    if (command === "clear") {
      setEntries([]);
      return;
    }
    if (command === "") {
      setEntries((es) => [...es, { prompt, command, output: "" }]);
      return;
    }
    setBusy(true);
    try {
      const text = await query({ kind: "terminal", router, command });
      setEntries((es) => [...es, { prompt, command, output: text ?? "Router unavailable" }]);
      if (text !== null) recordOrientation({ kind: "terminal", command, output: text });
    } catch (err) {
      setEntries((es) => [...es, { prompt, command, output: err instanceof Error ? err.message : String(err) }]);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };

  const onKeyDown = (e: TargetedKeyboardEvent<HTMLInputElement>) => {
    keepKeys(e);
    if (e.key === "Enter") {
      e.preventDefault();
      if (!busy) void submit();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (cursor === 0) return;
      if (cursor === history.length) setPendingLine(line);
      setCursor(cursor - 1);
      setLine(history[cursor - 1]!);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (cursor >= history.length) return;
      setCursor(cursor + 1);
      setLine(cursor + 1 === history.length ? pendingLine : history[cursor + 1]!);
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setEntries([]);
    }
  };

  return (
    <div class="term" onClick={() => input.current?.focus()}>
      <div ref={out} class="term-out">
        {entries.map((en, i) => (
          <div key={i} class="term-entry">
            <div class="term-cmd">
              <span class="term-prompt">{en.prompt}</span> {en.command}
            </div>
            {en.output !== "" && <pre class="term-text">{en.output}</pre>}
          </div>
        ))}
        <div class="term-line">
          <span class="term-prompt">{prompt}</span>
          <input
            ref={input}
            class="term-input"
            data-orient="terminal-input"
            spellcheck={false}
            autocomplete="off"
            aria-label={`${hostname} terminal`}
            value={line}
            onInput={(e) => setLine(e.currentTarget.value)}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
    </div>
  );
}
