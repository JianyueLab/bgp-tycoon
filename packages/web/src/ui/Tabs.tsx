/** @jsxImportSource preact */
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";

export interface Tab {
  id: string;
  label: string;
  render: () => ComponentChildren;
}

export function Tabs({ tabs, class: cls }: { tabs: readonly Tab[]; class?: string }) {
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <div class={`tabs ${cls ?? ""}`}>
      <div class="tab-bar" role="tablist">
        {tabs.map((t) => (
          <button
            type="button"
            role="tab"
            aria-selected={t.id === current?.id}
            class={t.id === current?.id ? "tab active" : "tab"}
            onClick={() => setActive(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div class="tab-body" role="tabpanel">
        {current?.render()}
      </div>
    </div>
  );
}
