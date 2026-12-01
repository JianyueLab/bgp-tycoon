import { dateLabel } from "../calendar.ts";
import { money } from "../format.ts";
import type { Speed } from "../protocol.ts";
import { view, world } from "../store.ts";

const SPEED_LABEL: Record<Speed, string> = { 0: "II", 1: "▶", 2: "▶▶", 3: "▶▶▶" };

export function TopBar() {
  const w = world.value;
  const v = view.value;
  if (!w || !v) return null;
  const name = w.ases.find((a) => a.asn === w.playerAsn)?.name ?? "";
  const latest = v.log.at(-1);
  return (
    <header class="topbar">
      <span class="id">
        AS{w.playerAsn} · {name} · {dateLabel(v.tick)}
      </span>
      <span class={v.cash < 0 ? "cash negative" : "cash"}>{money(v.cash)}</span>
      <span class={v.speed === 0 ? "speed paused" : "speed"} title="Space pauses, 1/2/3 set speed">
        {SPEED_LABEL[v.speed]}
      </span>
      <span class={`latest ${latest?.kind ?? ""}`}>{latest?.text ?? ""}</span>
    </header>
  );
}
