import { useState } from "react";
import type { Client, Effect } from "../rpc.ts";

/** Minimal shell window for demoing the RPC path; replaced by the Terminal app. */
export function Console({ client, devId, sessionId, onEffect }: { client: Client; devId: string; sessionId: string; onEffect: (e: Effect) => void }) {
  const [lines, setLines] = useState<string[]>([]);
  const [input, setInput] = useState("");
  return (
    <div className="console">
      <pre>{lines.join("")}</pre>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const line = input;
          setInput("");
          const r = await client.shell(devId, sessionId, line);
          setLines((ls) => (r.effects.some((x) => x.kind === "clear") ? [] : [...ls, `$ ${line}\n`, r.output]));
          r.effects.forEach(onEffect);
        }}
      >
        <span>$ </span>
        <input aria-label="command" value={input} onChange={(e) => setInput(e.target.value)} autoFocus />
      </form>
    </div>
  );
}
