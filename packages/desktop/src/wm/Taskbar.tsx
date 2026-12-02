import { openOrder, type Win } from "./state.ts";

export function Taskbar({ windows, focused, onClick }: { windows: Win[]; focused: number | null; onClick: (id: number) => void }) {
  return (
    <footer className="taskbar">
      {openOrder(windows).map((w) => (
        <button
          key={w.id}
          type="button"
          className={`taskbar-btn${w.id === focused ? " active" : ""}${w.minimized ? " minimized" : ""}`}
          aria-pressed={w.id === focused}
          onClick={() => onClick(w.id)}
        >
          {w.title}
        </button>
      ))}
    </footer>
  );
}
