import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS, loadLocale, loadSettings, LOCALE_KEY, normalizeSettings, SETTINGS_KEY, settingsStyle, slotSettings, storeLocale, storeSettings } from "./settings.ts";

test("settings clamp font to 11–20 and snap scale; the tour is not done unless stored so", () => {
  expect(normalizeSettings({ scale: 3, fontSize: 99 })).toEqual({ scale: 1, fontSize: 20, tourDone: false, confirmEndDay: true });
  expect(normalizeSettings({ scale: 1.5, fontSize: 2, tourDone: true, confirmEndDay: false })).toEqual({ scale: 1.5, fontSize: 11, tourDone: true, confirmEndDay: false });
  expect(normalizeSettings({})).toEqual({ scale: 1, fontSize: 14, tourDone: false, confirmEndDay: true });
  expect(settingsStyle({ scale: 2, fontSize: 16, tourDone: false, confirmEndDay: true })).toEqual({ "--ui-scale": "2", "--ui-font": "16px" });
});

test("settings persist in key-value storage; bad data falls back to defaults", () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  storeSettings(storage, { scale: 1.25, fontSize: 18, tourDone: true, confirmEndDay: true });
  expect(loadSettings(storage)).toEqual({ scale: 1.25, fontSize: 18, tourDone: true, confirmEndDay: true });
  map.set(SETTINGS_KEY, "{broken");
  expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
});

test("the locale is stored on its own; the first run takes the browser's", () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  expect(loadLocale(storage, ["zh-TW", "en"])).toBe("zh-TW");
  expect(loadLocale(storage, ["de"])).toBe("en");
  storeLocale(storage, "ja");
  expect(map.get(LOCALE_KEY)).toBe("ja");
  expect(loadLocale(storage, ["zh-CN"])).toBe("ja");
  map.set(LOCALE_KEY, "klingon");
  expect(loadLocale(storage, ["zh-CN"])).toBe("zh-CN");
});

test("a loaded slot keeps this browser's tour and end-day prompt", () => {
  const current = { scale: 1, fontSize: 14, tourDone: true, confirmEndDay: false };
  const old = normalizeSettings({ scale: 2, fontSize: 16 });
  expect(slotSettings(old, current)).toEqual({ scale: 2, fontSize: 16, tourDone: true, confirmEndDay: false });
});
