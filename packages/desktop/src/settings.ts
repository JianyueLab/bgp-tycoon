export interface Settings {
  scale: number;
  fontSize: number;
}
export const SCALES = [1, 1.25, 1.5, 2] as const;
export const FONT_MIN = 10;
export const FONT_MAX = 24;
export const DEFAULT_SETTINGS: Settings = { scale: 1, fontSize: 14 };

export function normalizeSettings(s: Partial<Settings>): Settings {
  const scale = SCALES.find((v) => v === s.scale) ?? DEFAULT_SETTINGS.scale;
  const raw = Number.isFinite(s.fontSize) ? Math.round(s.fontSize as number) : DEFAULT_SETTINGS.fontSize;
  return { scale, fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, raw)) };
}

/** CSS custom properties applied to the desktop root. */
export function settingsStyle(s: Settings): Record<string, string> {
  return { "--ui-scale": String(s.scale), "--ui-font": `${s.fontSize}px` };
}
