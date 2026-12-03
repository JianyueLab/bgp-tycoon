/**
 * Editors open in Terminal tabs, each reporting its file as `devId:path` while it has unsaved changes (else null).
 * End day lists those files before the day ends.
 */
export const openEditors = new Map<object, () => string | null>();
export const unsavedFiles = (): string[] => [...openEditors.values()].flatMap((f) => f() ?? []);
