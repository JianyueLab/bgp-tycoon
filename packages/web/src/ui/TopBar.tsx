import { money } from "../format.ts";
import type { Speed } from "../protocol.ts";
import { setSpeed, view, world } from "../store.ts";
import { BuildMenu } from "./BuildMenu.tsx";
import { HelpMenu } from "./Help.tsx";
import { mapMode, modal, toggleMapMode } from "./uiState.ts";

const SPEEDS: readonly { speed: Speed; label: string; title: string }[] = [
  { speed: 0, label: "II", title: "Pause (Space)" },
  { speed: 1, label: "▶", title: "1 day/s (1)" },
  { speed: 2, label: "▶▶", title: "2 days/s (2)" },
  { speed: 3, label: "▶▶▶", title: "4 days/s (3)" },
];

export function TopBar() {
  const w = world.value;
  const v = view.value;
  if (!w || !v) return null;
  const name = w.ases.find((a) => a.asn === w.playerAsn)?.name ?? "";
  const alert = v.alerts.at(-1);
  return (
    <header class="topbar">
      <span class="id">
        AS{w.playerAsn} · {name}
      </span>
      <span class="day">Day {v.day}</span>
      <span class={v.cash < 0 ? "cash negative" : "cash"} title={`Monthly profit ${money(v.monthlyProfit)}`}>
        {money(v.cash)}
      </span>
      <span class="score" title="Operations score: mean of the last 30 days">
        Score {Math.round(v.score)}
      </span>
      <span class="speeds" role="group" aria-label="Speed">
        {SPEEDS.map((s) => (
          <button type="button" class={v.speed === s.speed ? "active" : ""} aria-pressed={v.speed === s.speed} title={s.title} onClick={() => setSpeed(s.speed)}>
            {s.label}
          </button>
        ))}
      </span>
      <button type="button" class="map-toggle" title="Toggle the map view (Tab)" data-orient="map-toggle" onClick={toggleMapMode}>
        {mapMode.value === "world" ? "World" : "My network"}
      </button>
      <BuildMenu />
      <button type="button" class="save" onClick={() => (modal.value = "save")}>
        Save
      </button>
      <HelpMenu />
      <span class="latest alert" title={alert?.explain}>
        {alert ? `Day ${alert.day}: ${alert.text}` : ""}
      </span>
    </header>
  );
}
