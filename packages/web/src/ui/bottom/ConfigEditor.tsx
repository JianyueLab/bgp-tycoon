import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX, TargetedEvent, TargetedKeyboardEvent } from "preact";
import type { Diagnostic } from "@bgp-tycoon/core";
import type { DiffLine } from "@bgp-tycoon/engine";
import type { ConfigInfo, ConfigRef } from "../../protocol.ts";
import { act, drafts, followEngineDraft, query, selectedRouter, setDraft, view } from "../../store.ts";
import { highlight } from "./highlight.ts";
import "./editor.css";

interface DiffShown { title: string; lines: DiffLine[] }
type Status = { kind: "ok" | "error" | "info"; text: string } | null;

/** The text the editor starts from: on Normal the engine's draft (applied text plus suggested snippets), else the applied text. */
export function seedDraft(info: ConfigInfo, difficulty: string | undefined): string {
  return difficulty === "normal" ? info.draft : info.applied;
}

/** Stops game hotkeys (Space, 1/2/3, Tab) from seeing keys typed in the editor or terminal. */
export function keepKeys(e: KeyboardEvent): void {
  e.stopPropagation();
}

function Highlighted({ text }: { text: string }): JSX.Element {
  return (
    <>
      {highlight(text).map((line, i) => (
        <span key={i}>
          {line.map((t, j) => (t.kind === "plain" ? t.text : <span key={j} class={`hl-${t.kind}`}>{t.text}</span>))}
          {"\n"}
        </span>
      ))}
    </>
  );
}

function Gutter({ lines, diagnostics }: { lines: number; diagnostics: Diagnostic[] }): JSX.Element {
  const byLine = new Map<number, Diagnostic[]>();
  for (const d of diagnostics) byLine.set(d.line, [...(byLine.get(d.line) ?? []), d]);
  return (
    <div class="cfg-gutter" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => {
        const ds = byLine.get(i + 1);
        const sev = ds?.some((d) => d.severity === "error") ? "error" : ds ? "warning" : null;
        return (
          <div key={i} class={sev ? `cfg-ln cfg-ln-${sev}` : "cfg-ln"} data-line={i + 1} title={ds?.map((d) => d.message).join("\n")}>
            {sev ? (sev === "error" ? "!" : "?") : ""}
            {i + 1}
          </div>
        );
      })}
    </div>
  );
}

/** Config tab: the selected router's draft with highlighting, Check/Apply, diagnostics, history, diffs and rollback. */
export function ConfigEditor(): JSX.Element {
  const router = selectedRouter.value;
  const v = view.value;
  const hostname = v?.assets.routers.find((r) => r.id === router)?.hostname;
  const [info, setInfo] = useState<ConfigInfo | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [status, setStatus] = useState<Status>(null);
  const [diff, setDiff] = useState<DiffShown | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const pre = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);

  const refresh = async (r: number) => {
    const got = await query({ kind: "config", router: r });
    if (selectedRouter.peek() !== r) return;
    setInfo(got);
    // Normal: new assets append snippets to the engine draft; Easy: the engine rewrites the applied config.
    if (got) followEngineDraft(r, seedDraft(got, view.peek()?.difficulty));
  };

  useEffect(() => {
    setInfo(null);
    setDiagnostics([]);
    setStatus(null);
    setDiff(null);
    if (router !== null) void refresh(router);
  }, [router]);

  // History and the applied text change with rollbacks, snippets and events; follow them.
  const netVersion = v?.netVersion;
  useEffect(() => {
    if (router !== null && info) void refresh(router);
  }, [netVersion]);

  if (router === null || hostname === undefined) return <div class="cfg cfg-empty">Select one of your routers to edit its config.</div>;

  const text = drafts.value[router] ?? info?.applied ?? "";
  const lineCount = text.split("\n").length;

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (err) {
      setStatus({ kind: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const check = () =>
    run(async () => {
      const ds = (await query({ kind: "check", router, text })) ?? [];
      setDiagnostics(ds);
      const errors = ds.filter((d) => d.severity === "error").length;
      setStatus(errors > 0 ? { kind: "error", text: `${errors} error${errors === 1 ? "" : "s"}` } : { kind: "ok", text: ds.length > 0 ? `OK, ${ds.length} warning${ds.length === 1 ? "" : "s"}` : "OK" });
    });

  const apply = () =>
    run(async () => {
      const res = await act({ type: "applyConfig", router, text });
      if (res.ok) {
        setDiagnostics([]);
        setStatus({ kind: "ok", text: "Applied" });
      } else {
        setDiagnostics(res.diagnostics);
        setStatus({ kind: "error", text: res.error });
      }
      await refresh(router);
    });

  const rollback = (index: number) =>
    run(async () => {
      const entry = info?.history[index];
      const res = await act({ type: "rollbackConfig", router, index });
      if (!res.ok) {
        setDiagnostics(res.diagnostics);
        setStatus({ kind: "error", text: res.error });
        return;
      }
      if (entry) setDraft(router, entry.text);
      setDiagnostics([]);
      setStatus({ kind: "ok", text: `Rolled back to version ${index + 1}` });
      await refresh(router);
    });

  const showDiff = (title: string, a: ConfigRef) =>
    run(async () => {
      const lines = await query({ kind: "diff", router, a, b: { kind: "text", text } });
      setDiff({ title, lines: lines ?? [] });
    });

  const revert = () => {
    if (!info) return;
    setDraft(router, seedDraft(info, v?.difficulty));
    setDiagnostics([]);
    setStatus({ kind: "info", text: "Draft reverted" });
  };

  const onInput = (e: TargetedEvent<HTMLTextAreaElement>) => setDraft(router, e.currentTarget.value);

  const onKeyDown = (e: TargetedKeyboardEvent<HTMLTextAreaElement>) => {
    keepKeys(e);
    if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const { selectionStart: s, selectionEnd: end } = el;
      setDraft(router, el.value.slice(0, s) + "\t" + el.value.slice(end));
      queueMicrotask(() => el.setSelectionRange(s + 1, s + 1));
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void check();
    }
  };

  const onScroll = () => {
    const el = area.current;
    if (!el) return;
    if (pre.current) {
      pre.current.scrollTop = el.scrollTop;
      pre.current.scrollLeft = el.scrollLeft;
    }
    if (gutter.current) gutter.current.scrollTop = el.scrollTop;
  };

  const jump = (d: Diagnostic) => {
    const el = area.current;
    if (!el) return;
    const lines = text.split("\n");
    const pos = lines.slice(0, d.line - 1).reduce((n, l) => n + l.length + 1, 0) + Math.max(0, d.col - 1);
    el.focus();
    el.setSelectionRange(pos, pos);
  };

  const history = info?.history ?? [];
  const dirty = info !== null && text !== info.applied;

  return (
    <div class="cfg">
      <div class="cfg-main">
        <div class="cfg-toolbar">
          <span class="cfg-file">
            {hostname}: bird.conf{dirty ? " (modified)" : ""}
          </span>
          <button type="button" disabled={busy} onClick={check} title="Ctrl+Enter">
            Check
          </button>
          <button type="button" disabled={busy || !dirty} onClick={apply} data-orient="config-apply">
            Apply
          </button>
          <button type="button" disabled={busy || !info} onClick={revert}>
            Revert
          </button>
          <button type="button" disabled={busy || !info} onClick={() => showDiff("Diff vs applied", { kind: "applied" })}>
            Diff vs applied
          </button>
          {status && <span class={`cfg-status cfg-status-${status.kind}`}>{status.text}</span>}
        </div>
        <div class="cfg-body" data-orient="config-editor">
          <div ref={gutter} class="cfg-gutter-wrap">
            <Gutter lines={lineCount} diagnostics={diagnostics} />
          </div>
          <div class="cfg-code">
            <pre ref={pre} class="cfg-hl" aria-hidden="true">
              <Highlighted text={text} />
            </pre>
            <textarea
              ref={area}
              class="cfg-text"
              spellcheck={false}
              autocomplete="off"
              wrap="off"
              aria-label={`${hostname} bird.conf`}
              value={text}
              onInput={onInput}
              onKeyDown={onKeyDown}
              onScroll={onScroll}
            />
          </div>
        </div>
        {diagnostics.length > 0 && (
          <ul class="cfg-diags">
            {diagnostics.map((d, i) => (
              <li key={i} class={`cfg-diag cfg-diag-${d.severity}`} onClick={() => jump(d)}>
                line {d.line}:{d.col}: {d.severity}: {d.message}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div class="cfg-side">
        {diff ? (
          <div class="cfg-diff">
            <div class="cfg-side-head">
              <span>{diff.title}</span>
              <button type="button" onClick={() => setDiff(null)}>
                Close
              </button>
            </div>
            {diff.lines.every((l) => l.op === " ") ? (
              <div class="cfg-diff-none">No differences.</div>
            ) : (
              <pre class="cfg-diff-text">
                {diff.lines.map((l, i) => (
                  <span key={i} class={l.op === "+" ? "diff-add" : l.op === "-" ? "diff-del" : "diff-same"}>
                    {l.op}
                    {l.text}
                    {"\n"}
                  </span>
                ))}
              </pre>
            )}
          </div>
        ) : (
          <div class="cfg-history">
            <div class="cfg-side-head">History</div>
            {history.length === 0 ? (
              <div class="cfg-history-none">Nothing applied yet.</div>
            ) : (
              <ol class="cfg-history-list">
                {history
                  .map((h, i) => ({ h, i }))
                  .reverse()
                  .map(({ h, i }) => (
                    <li key={i} class="cfg-version">
                      <span>
                        v{i + 1} day {h.day} {h.note}
                      </span>
                      <button type="button" disabled={busy} onClick={() => showDiff(`Diff vs version ${i + 1}`, { kind: "version", index: i })}>
                        Diff
                      </button>
                      <button type="button" disabled={busy || h.text === info?.applied} onClick={() => rollback(i)}>
                        Rollback
                      </button>
                    </li>
                  ))}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
