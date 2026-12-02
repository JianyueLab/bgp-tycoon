import type { FunctionComponent } from "preact";
import { money } from "../../format.ts";
import { view } from "../store.ts";
import { ConfigEditor } from "./bottom/ConfigEditor.tsx";
import { Terminal } from "./bottom/Terminal.tsx";
import { BuildModal } from "./BuildMenu.tsx";
import { MapView } from "./MapView.tsx";
import { RouterPanel } from "./RouterPanel.tsx";
import { TopBar } from "./TopBar.tsx";
import { bottomTab, type BottomTab } from "./uiState.ts";

/** Newest first, with the explanation events carry. */
function Log() {
  const log = view.value?.log ?? [];
  return (
    <ul class="log">
      {log
        .slice()
        .reverse()
        .map((l) => (
          <li class={l.kind} title={l.explain}>
            <span class="dim">Day {l.day}</span> {l.text}
          </li>
        ))}
    </ul>
  );
}

function Bills() {
  const ledger = view.value?.ledger ?? [];
  if (ledger.length === 0) return <p class="dim">Nothing booked in the last 30 days.</p>;
  return (
    <table class="ledger">
      <tbody>
        {ledger.map((l) => (
          <tr>
            <td class="dim">Day {l.day}</td>
            <td>{l.text}</td>
            <td class={l.cents < 0 ? "expense" : "income"}>{money(l.cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Score() {
  const c = view.value?.components;
  if (!c) return <p class="dim">The score starts after the first day.</p>;
  return (
    <table class="score-table">
      <tbody>
        {(["availability", "latency", "stability", "security", "financial", "total"] as const).map((k) => (
          <tr>
            <td>{k}</td>
            <td>{Math.round(c[k])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const TABS: readonly { id: BottomTab; label: string; body: FunctionComponent }[] = [
  { id: "config", label: "Config", body: ConfigEditor },
  { id: "terminal", label: "Terminal", body: Terminal },
  { id: "log", label: "Log", body: Log },
  { id: "bills", label: "Bills", body: Bills },
  { id: "score", label: "Score", body: Score },
];

function BottomTabs() {
  const current = TABS.find((t) => t.id === bottomTab.value) ?? TABS[0]!;
  const Body = current.body;
  return (
    <div class="tabs bottom">
      <div class="tab-bar" role="tablist">
        {TABS.map((t) => (
          <button type="button" role="tab" aria-selected={t.id === current.id} class={t.id === current.id ? "tab active" : "tab"} onClick={() => (bottomTab.value = t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      <div class="tab-body" role="tabpanel">
        <Body />
      </div>
    </div>
  );
}

export function Layout() {
  return (
    <div class="game v2">
      <TopBar />
      <div class="main">
        <div class="centre">
          <MapView />
          <BottomTabs />
        </div>
        <aside class="side">
          <RouterPanel />
        </aside>
      </div>
      <BuildModal />
    </div>
  );
}
