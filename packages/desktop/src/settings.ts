import { detectLocale, isLocale, type Locale } from "@bgp-tycoon/i18n";

export interface Settings {
  scale: number;
  fontSize: number;
  /** The first-run desktop tour was finished or skipped. */
  tourDone: boolean;
  /** End day and Skip days ask first. */
  confirmEndDay: boolean;
}
export const SCALES = [1, 1.25, 1.5, 2] as const;
export const FONT_MIN = 11;
export const FONT_MAX = 20;
export const DEFAULT_SETTINGS: Settings = { scale: 1, fontSize: 14, tourDone: false, confirmEndDay: true };
export const SETTINGS_KEY = "bgp-tycoon.settings";

export function normalizeSettings(s: Partial<Settings>): Settings {
  const scale = SCALES.find((v) => v === s.scale) ?? DEFAULT_SETTINGS.scale;
  const raw = typeof s.fontSize === "number" && Number.isFinite(s.fontSize) ? Math.round(s.fontSize) : DEFAULT_SETTINGS.fontSize;
  return { scale, fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, raw)), tourDone: s.tourDone === true, confirmEndDay: s.confirmEndDay !== false };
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

/** The locale lives under its own key, apart from the settings saved in slots: loading a save never changes it. */
export const LOCALE_KEY = "bgp-tycoon.locale";

/** The stored locale, or on first run the browser's. */
export function loadLocale(storage: Pick<Storage, "getItem">, languages: readonly string[]): Locale {
  try {
    const stored = storage.getItem(LOCALE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // Storage may be unavailable (private mode); fall through to the browser's languages.
  }
  return detectLocale(languages);
}

export function storeLocale(storage: Pick<Storage, "setItem">, locale: Locale): void {
  storage.setItem(LOCALE_KEY, locale);
}

/**
 * The settings a loaded slot brings: its scale and font size. The tour and the end-day prompt belong to this browser,
 * so a slot saved before they changed (or before the prompt existed) does not bring them back.
 */
export function slotSettings(restored: Settings, current: Settings): Settings {
  return { ...restored, tourDone: restored.tourDone || current.tourDone, confirmEndDay: current.confirmEndDay };
}
