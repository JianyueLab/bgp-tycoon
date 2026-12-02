import type { View } from "../rpc.ts";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  /** Count shown next to the label (e.g. unread mail); hidden when 0. */
  badge?: number;
}

export function formatCash(cash: number): string {
  return `${cash < 0 ? "-" : ""}$${Math.abs(cash).toLocaleString("en-US")}`;
}

export function MenuBar({ view, menu, onEndDay, onSkipDays }: { view: View | null; menu: MenuItem[]; onEndDay: () => void; onSkipDays: () => void }) {
  return (
    <header className="menubar" role="menubar">
      <span className="menubar-logo" aria-label="NetOS">◆</span>
      {menu.map((m) => (
        <button key={m.label} type="button" role="menuitem" className="menubar-item" onClick={m.onSelect}>
          {m.label}
          {m.badge ? <span className="menubar-badge" aria-label={`${m.badge} unread`}>{m.badge}</span> : null}
        </button>
      ))}
      <span className="menubar-spacer" />
      {view && (
        <>
          <span className="menubar-company">{view.company}</span>
          <span className="menubar-date">Day {view.day}</span>
          <span className="menubar-cash">{formatCash(view.cash)}</span>
          <span className={`menubar-alert ${view.alert ? "on" : "off"}`} title={view.alert ? "Alerts" : "All clear"} aria-label={view.alert ? "alert" : "ok"} />
          <button type="button" className="menubar-item" onClick={onEndDay}>
            End day
          </button>
          <button type="button" className="menubar-item" onClick={onSkipDays} title="End days until new mail arrives">
            Skip days
          </button>
        </>
      )}
    </header>
  );
}
