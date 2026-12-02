export interface Settings {
  scale: number;
  fontSize: number;
  /** The first-run desktop tour was finished or skipped. */
  tourDone: boolean;
}
export const SCALES = [1, 1.25, 1.5, 2] as const;
export const FONT_MIN = 11;
export const FONT_MAX = 20;
export const DEFAULT_SETTINGS: Settings = { scale: 1, fontSize: 14, tourDone: false };
export const SETTINGS_KEY = "bgp-tycoon.settings";

export function normalizeSettings(s: Partial<Settings>): Settings {
  const scale = SCALES.find((v) => v === s.scale) ?? DEFAULT_SETTINGS.scale;
  const raw = typeof s.fontSize === "number" && Number.isFinite(s.fontSize) ? Math.round(s.fontSize) : DEFAULT_SETTINGS.fontSize;
  return { scale, fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, raw)), tourDone: s.tourDone === true };
}

/** CSS custom properties applied to the desktop root. */
export function settingsStyle(s: Settings): Record<string, string> {
  return { "--ui-scale": String(s.scale), "--ui-font": `${s.fontSize}px` };
}

type KeyValue = Pick<Storage, "getItem" | "setItem">;

export function loadSettings(storage: KeyValue): Settings {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    return raw ? normalizeSettings(JSON.parse(raw) as Partial<Settings>) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function storeSettings(storage: KeyValue, s: Settings): void {
  storage.setItem(SETTINGS_KEY, JSON.stringify(s));
}
