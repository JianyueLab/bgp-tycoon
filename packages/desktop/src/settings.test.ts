import { expect, test } from "bun:test";
import { DEFAULT_SETTINGS, loadSettings, normalizeSettings, SETTINGS_KEY, settingsStyle, storeSettings } from "./settings.ts";

test("settings clamp font to 11–20 and snap scale; the tour is not done unless stored so", () => {
  expect(normalizeSettings({ scale: 3, fontSize: 99 })).toEqual({ scale: 1, fontSize: 20, tourDone: false });
  expect(normalizeSettings({ scale: 1.5, fontSize: 2, tourDone: true })).toEqual({ scale: 1.5, fontSize: 11, tourDone: true });
  expect(normalizeSettings({})).toEqual({ scale: 1, fontSize: 14, tourDone: false });
  expect(settingsStyle({ scale: 2, fontSize: 16, tourDone: false })).toEqual({ "--ui-scale": "2", "--ui-font": "16px" });
});

test("settings persist in key-value storage; bad data falls back to defaults", () => {
  const map = new Map<string, string>();
  const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  storeSettings(storage, { scale: 1.25, fontSize: 18, tourDone: true });
  expect(loadSettings(storage)).toEqual({ scale: 1.25, fontSize: 18, tourDone: true });
  map.set(SETTINGS_KEY, "{broken");
  expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
});
