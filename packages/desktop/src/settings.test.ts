import { expect, test } from "bun:test";
import { normalizeSettings, settingsStyle } from "./settings.ts";

test("settings clamp font and snap scale", () => {
  expect(normalizeSettings({ scale: 3, fontSize: 99 })).toEqual({ scale: 1, fontSize: 24 });
  expect(normalizeSettings({ scale: 1.5, fontSize: 2 })).toEqual({ scale: 1.5, fontSize: 10 });
  expect(normalizeSettings({})).toEqual({ scale: 1, fontSize: 14 });
  expect(settingsStyle({ scale: 2, fontSize: 16 })).toEqual({ "--ui-scale": "2", "--ui-font": "16px" });
});
