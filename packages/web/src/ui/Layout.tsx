/** @jsxImportSource preact */
import { CityPanel } from "./CityPanel.tsx";
import { MapView } from "./MapView.tsx";
import { Customers } from "./panels/Customers.tsx";
import { Peers } from "./panels/Peers.tsx";
import { Tabs, type Tab } from "./Tabs.tsx";
import { Toast } from "./Toast.tsx";
import { TopBar } from "./TopBar.tsx";

/** Placeholder for panels built by other tasks; integration swaps in the real component. */
const todo = (label: string) => () => <div class="todo-panel">{label}</div>;

const RIGHT_TABS: readonly Tab[] = [
  { id: "peers", label: "Peers", render: () => <Peers /> },
  { id: "customers", label: "Customers", render: () => <Customers /> },
  { id: "policy", label: "Policy", render: todo("Policy") },
  { id: "lg", label: "Looking glass", render: todo("Looking glass") },
];

const BOTTOM_TABS: readonly Tab[] = [
  { id: "report", label: "Report", render: todo("Report") },
  { id: "log", label: "Log", render: todo("Log") },
  { id: "traceroute", label: "Traceroute", render: todo("Traceroute") },
  { id: "tutorial", label: "Tutorial", render: todo("Tutorial") },
];

export function Layout() {
  return (
    <div class="game">
      <TopBar />
      {/* Tutorial hint line mounts here. */}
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
      {/* Overlays: Explainer and EndScreen mount here. */}
      <div class="overlays" />
      <Toast />
    </div>
  );
}
