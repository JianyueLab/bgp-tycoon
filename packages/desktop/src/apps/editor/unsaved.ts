/**
 * Files with unsaved changes in an open editor, as `devId:path`; End day lists them before the day ends. Kept out of
 * `Editor.tsx`, which loads with CodeMirror on the first `vi`.
 */
export const unsaved = new Map<object, string>();
export const unsavedFiles = (): string[] => [...unsaved.values()];
