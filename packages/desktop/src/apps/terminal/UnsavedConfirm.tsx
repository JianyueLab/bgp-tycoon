import { useCallback, useState, type ReactNode } from "react";
import { useT } from "../../i18n.tsx";
import type { DeviceView } from "../../rpc.ts";
import { Confirm } from "../../wm/Confirm.tsx";
import { dirtyEditors, type OpenEditor, type Scope } from "./unsaved.ts";

interface Ask {
  /** Editors still unsaved; one saved by Save leaves the list. */
  editors: OpenEditor[];
  /** The save that failed last, shown in the box. */
  failed: { editor: OpenEditor; error: string } | null;
  resolve: (go: boolean) => void;
}

/**
 * Asks before an action ends editors with unsaved changes (closing a tab or a Terminal window, Load, New game).
 * `confirmUnsaved(scope)` resolves true when the action may go ahead — nothing unsaved, Save (every listed editor
 * saved through its own save path) or Discard — and false on Cancel. The caller renders `dialog`.
 */
export function useConfirmUnsaved(devices: readonly DeviceView[]): { confirmUnsaved: (scope: Scope) => Promise<boolean>; dialog: ReactNode } {
  const [ask, setAsk] = useState<Ask | null>(null);
  const confirmUnsaved = useCallback((scope: Scope): Promise<boolean> => {
    const editors = dirtyEditors(scope);
    if (editors.length === 0) return Promise.resolve(true);
    const { promise, resolve } = Promise.withResolvers<boolean>();
    setAsk({ editors, failed: null, resolve });
    return promise;
  }, []);
  const finish = (go: boolean) => {
    ask?.resolve(go);
    setAsk(null);
  };
  const save = async () => {
    if (!ask) return;
    const left = [...ask.editors];
    while (left.length > 0) {
      const editor = left[0]!;
      const error = await editor.save();
      if (error !== null) return setAsk({ ...ask, editors: left, failed: { editor, error } });
      left.shift();
    }
    finish(true);
  };
  const dialog = ask ? <UnsavedDialog devices={devices} ask={ask} onSave={() => void save()} onDiscard={() => finish(true)} onCancel={() => finish(false)} /> : null;
  return { confirmUnsaved, dialog };
}

/** The box itself: a component, so its strings follow the desktop's language wherever the hook is used. */
function UnsavedDialog({ devices, ask, onSave, onDiscard, onCancel }: { devices: readonly DeviceView[]; ask: Ask; onSave: () => void; onDiscard: () => void; onCancel: () => void }) {
  const tr = useT();
  const name = (e: OpenEditor) => `${devices.find((d) => d.id === e.devId)?.hostname ?? e.devId}:${e.path() || tr("editor.unnamed")}`;
  return (
    <Confirm title={tr("unsaved.title")} okLabel={tr("unsaved.save")} other={{ label: tr("unsaved.discard"), onClick: onDiscard }} onOk={onSave} onCancel={onCancel}>
      <p>{tr("unsaved.question")}</p>
      <ul>
        {ask.editors.map((e, i) => (
          <li key={i}>{name(e)}</li>
        ))}
      </ul>
      {ask.failed && <p role="alert">{tr("editor.notSaved", { file: name(ask.failed.editor), error: ask.failed.error })}</p>}
    </Confirm>
  );
}
