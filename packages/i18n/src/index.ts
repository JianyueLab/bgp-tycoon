/**
 * Localisation (spec §10): typed message keys, per-locale catalogues with fallback to `en`, an ICU-style
 * formatter (`format.ts`) and `Intl` for numbers and money. The game stores player-facing text as `Text`
 * (`{key, params}`); the desktop renders it in the current locale.
 *
 * Only `en` is built in. `all.ts` adds every other catalogue on import (tests, tools); `lazy.ts` loads one on demand
 * (the desktop, before it shows that language).
 */
import { formatNodes, parse, placeholders, type Formatters } from "./format.ts";
import { en, type MessageKey, type Messages } from "./locales/en.ts";

export { en, type MessageKey, type Messages } from "./locales/en.ts";
export { parse, placeholders } from "./format.ts";

export const LOCALES = ["en", "zh-CN", "zh-TW", "ja"] as const;
export type Locale = (typeof LOCALES)[number];

/** Each locale's name in its own language, for the Settings switch. */
export const LOCALE_NAMES: Readonly<Record<Locale, string>> = { en: "English", "zh-CN": "简体中文", "zh-TW": "繁體中文", ja: "日本語" };

/** Catalogues in use: `en` and those added with `addCatalogue`. */
const catalogues: Partial<Record<Locale, Partial<Messages>>> = { en };

/** Makes `messages` the catalogue of `locale`; until then text in `locale` renders in `en`. */
export function addCatalogue(locale: Locale, messages: Partial<Messages>): void {
  catalogues[locale] = messages;
}

export const hasCatalogue = (locale: Locale): boolean => catalogues[locale] !== undefined;

/** A param: plain text, a number, nested text, or a list of those. */
export type Param = string | number | Text | readonly Param[];
export type Params = Readonly<Record<string, Param>>;

/** Player-facing text as the game stores it. */
export interface Text {
  key: MessageKey;
  params?: Params;
}

/** Builds a `Text`; `params` is left out when there are none, so saves stay small. */
export const tx = (key: MessageKey, params?: Params): Text => (params === undefined ? { key } : { key, params });

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);
export const isMessageKey = (v: unknown): v is MessageKey => typeof v === "string" && Object.hasOwn(en, v);

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Whether `v` is a well-formed param (for the save codec). */
export function isParam(v: unknown): v is Param {
  if (typeof v === "string") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isParam);
  return isText(v);
}

/** Whether `v` is a well-formed `Text` with a known key (for the save codec). */
export function isText(v: unknown): v is Text {
  if (!isObject(v) || !isMessageKey(v.key)) return false;
  if (Object.keys(v).some((k) => k !== "key" && k !== "params")) return false;
  if (v.params === undefined) return !("params" in v);
  return isObject(v.params) && Object.values(v.params).every(isParam);
}

/** The first supported locale among the browser's languages; `en` when none is. */
export function detectLocale(languages: readonly string[]): Locale {
  for (const raw of languages) {
    const l = raw.toLowerCase();
    if (l === "zh-tw" || l === "zh-hk" || l === "zh-mo" || l.startsWith("zh-hant")) return "zh-TW";
    if (l.startsWith("zh")) return "zh-CN";
    if (l.startsWith("ja")) return "ja";
    if (l.startsWith("en")) return "en";
  }
  return "en";
}

/** The template for `key` in `locale`, falling back to `en`. */
export const template = (locale: Locale, key: MessageKey): string => catalogues[locale]?.[key] ?? en[key];

const numberFormats = new Map<Locale, Intl.NumberFormat>();
const moneyFormats = new Map<string, Intl.NumberFormat>();
const listFormats = new Map<Locale, Intl.ListFormat>();

function cached<T>(map: Map<Locale, T>, locale: Locale, make: () => T): T {
  let f = map.get(locale);
  if (!f) map.set(locale, (f = make()));
  return f;
}

export const formatNumber = (locale: Locale, n: number): string => cached(numberFormats, locale, () => new Intl.NumberFormat(locale)).format(n);

/** Dollars: whole amounts without cents (`$66,227`), others with two decimals (`$1.85`, `$4.50`). */
export function formatMoney(locale: Locale, n: number): string {
  const digits = Number.isInteger(n) ? 0 : 2;
  const id = `${locale}:${digits}`;
  let f = moneyFormats.get(id);
  if (!f) moneyFormats.set(id, (f = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits })));
  return f.format(n);
}

export const formatList = (locale: Locale, items: readonly string[]): string => cached(listFormats, locale, () => new Intl.ListFormat(locale, { type: "conjunction" })).format(items);

/** A game day ("Day 12"). */
export const formatDay = (locale: Locale, day: number): string => t(locale, "common.day", { day });

const formatterCache = new Map<Locale, Formatters<Param>>();
const formatters = (locale: Locale): Formatters<Param> => cached(formatterCache, locale, () => makeFormatters(locale));

function makeFormatters(locale: Locale): Formatters<Param> {
  const f: Formatters<Param> = {
    locale,
    value: (v) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : Array.isArray(v) ? v.map(f.value).join(", ") : render(locale, v as Text)),
    number: (n) => formatNumber(locale, n),
    money: (n) => formatMoney(locale, n),
    list: (items) => formatList(locale, items),
  };
  return f;
}

/** The message `key` in `locale` with `params` filled in. */
export function t(locale: Locale, key: MessageKey, params: Params = {}): string {
  return formatNodes(parse(template(locale, key)), params, formatters(locale));
}

/** Renders stored text in `locale`. */
export const render = (locale: Locale, text: Text): string => t(locale, text.key, text.params);

/** Renders stored text in English: for tests and logs. */
export const english = (text: Text): string => render("en", text);

/** Placeholders `key` uses in `en`; a translation must use the same ones. */
export const enPlaceholders = (key: MessageKey): Set<string> => placeholders(en[key]);

/** An error the player sees (spec §10): its message is the English text, `text` renders in any locale. */
export class TextError extends Error {
  readonly text: Text;
  constructor(text: Text) {
    super(english(text));
    this.name = "TextError";
    this.text = text;
  }
}

/** `e`'s message in `locale`: the text of a `TextError` (or of an error carrying one across the worker boundary), else its message. */
export function errorMessage(locale: Locale, e: unknown): string {
  const text = isObject(e) || e instanceof Error ? (e as { text?: unknown }).text : undefined;
  if (isText(text)) return render(locale, text);
  return e instanceof Error ? e.message : String(e);
}
