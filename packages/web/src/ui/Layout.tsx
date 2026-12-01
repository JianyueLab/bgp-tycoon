import { Log } from "./bottom/Log.tsx";
import { Report } from "./bottom/Report.tsx";
import { Traceroute } from "./bottom/Traceroute.tsx";
import { Tutorial, TutorialHint } from "./bottom/Tutorial.tsx";
import { CityPanel } from "./CityPanel.tsx";
import { EndScreen } from "./EndScreen.tsx";
import { Explainer } from "./Explainer.tsx";
import { MapView } from "./MapView.tsx";
import { Customers } from "./panels/Customers.tsx";
import { LookingGlass } from "./panels/LookingGlass.tsx";
import { Peers } from "./panels/Peers.tsx";
import { Policy } from "./panels/Policy.tsx";
import { Tabs, type Tab } from "./Tabs.tsx";
import { Toast } from "./Toast.tsx";
import { TopBar } from "./TopBar.tsx";

const RIGHT_TABS: readonly Tab[] = [
  { id: "peers", label: "Peers", render: () => <Peers /> },
  { id: "customers", label: "Customers", render: () => <Customers /> },
  { id: "policy", label: "Policy", render: () => <Policy /> },
  { id: "lg", label: "Looking glass", render: () => <LookingGlass /> },
];

const BOTTOM_TABS: readonly Tab[] = [
  { id: "report", label: "Report", render: () => <Report /> },
  { id: "log", label: "Log", render: () => <Log /> },
  { id: "traceroute", label: "Traceroute", render: () => <Traceroute /> },
  { id: "tutorial", label: "Tutorial", render: () => <Tutorial /> },
];

export function Layout() {
  return (
    <div class="game">
      <TopBar />
      <TutorialHint />
      <div class="main">
        <div class="centre">
          <MapView />
          <Tabs class="bottom" tabs={BOTTOM_TABS} />
        </div>
        <aside class="side">
          <CityPanel />
          <Tabs class="right" tabs={RIGHT_TABS} />
        </aside>
      </div>
      <div class="overlays">
        <Explainer />
        <EndScreen />
      </div>
      <Toast />
    </div>
  );
}
