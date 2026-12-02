/**
 * English, the source catalogue. Keys are `area.thing`; templates use `format.ts` syntax and never contain literal
 * braces. Networking terms stay English in every locale (GLOSSARY.md).
 */
export const en = {
  "common.day": "Day {day}",

  "settings.display": "Display",
  "settings.scale": "Scale",
  "settings.fontSize": "Font size",
  "settings.px": "px",
  "settings.language": "Language",
  "settings.languageLabel": "Language",
} as const;

export type MessageKey = keyof typeof en;
export type Messages = { readonly [K in MessageKey]: string };
