import type { FunctionComponent } from "preact";
import { Bills } from "./bottom/Bills.tsx";
import { ConfigEditor } from "./bottom/ConfigEditor.tsx";
import { Log } from "./bottom/Log.tsx";
import { Score } from "./bottom/Score.tsx";
import { Terminal } from "./bottom/Terminal.tsx";
import { BuildModal } from "./BuildMenu.tsx";
import { Help } from "./Help.tsx";
import { MapView } from "./MapView.tsx";
import { SaveGame } from "./modals/SaveGame.tsx";
import { OrientHighlight, QuestCard } from "./QuestCard.tsx";
import { RouterPanel } from "./RouterPanel.tsx";
import { TermTip } from "./Term.tsx";
import { TopBar } from "./TopBar.tsx";
import { bottomTab, modal, openTab, type BottomTab } from "./uiState.ts";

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
          <button
            type="button"
            role="tab"
            aria-selected={t.id === current.id}
            class={t.id === current.id ? "tab active" : "tab"}
            data-orient={`tab-${t.id}`}
            onClick={() => openTab(t.id)}
          >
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

function OpenModal() {
  const id = modal.value;
  if (id === "save") return <SaveGame />;
  if (id === "help") return <Help />;
  return <BuildModal />;
}

export function Layout() {
  return (
    <div class="game">
      <TopBar />
      <div class="main">
        <div class="centre">
          <div class="map-area">
            <MapView />
            <QuestCard />
          </div>
          <BottomTabs />
        </div>
        <aside class="side">
          <RouterPanel />
        </aside>
      </div>
      <OpenModal />
      <OrientHighlight />
      <TermTip />
    </div>
  );
}
