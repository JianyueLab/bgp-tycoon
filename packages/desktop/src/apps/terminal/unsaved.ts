/** An editor open in a Terminal tab, as the unsaved-changes checks see it. */
export interface OpenEditor {
  devId: string;
  /** The file it holds (absolute path); `""` for a buffer not saved yet. */
  path(): string;
  /** The Terminal window (its window id) and tab it runs in. */
  window: number;
  tab: number;
  /** Unsaved changes worth asking about; never for a read-only file. */
  dirty(): boolean;
  /** Saves through the editor's normal save path; resolves to the error, or null. */
  save(): Promise<string | null>;
  /** Another editor wrote this editor's file. */
  changedOnDisk(): void;
}

/** Editors open in Terminal tabs, matched by device and path: two editors may hold one file. */
export const openEditors = new Set<OpenEditor>();

/** The editors an action ends: every one, one Terminal window's, or one tab's. */
export type Scope = "all" | { window: number; tab?: number };

export function dirtyEditors(scope: Scope): OpenEditor[] {
  return [...openEditors].filter((e) => e.dirty() && (scope === "all" || (e.window === scope.window && (scope.tab === undefined || e.tab === scope.tab))));
}

/** Files with unsaved changes as `devId:path`; End day lists them. */
export const unsavedFiles = (): string[] => dirtyEditors("all").map((e) => `${e.devId}:${e.path()}`);

/** `by` wrote `path` on `devId`: every other editor holding that file hears that it changed on disk. */
export function wrote(devId: string, path: string, by: OpenEditor): void {
  for (const e of openEditors) if (e !== by && e.devId === devId && e.path() === path) e.changedOnDisk();
}
