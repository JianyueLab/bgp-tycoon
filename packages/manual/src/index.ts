import { LOCALES, type Locale } from "@bgp-tycoon/i18n";
import { localeManual, parsePages, type LocaleManual, type Page, type SearchHit } from "./core.ts";
import { SOURCES as en } from "./pages/en.gen.ts";
import { SOURCES as ja } from "./pages/ja.gen.ts";
import { SOURCES as zhCN } from "./pages/zh-CN.gen.ts";
import { SOURCES as zhTW } from "./pages/zh-TW.gen.ts";

export * from "./core.ts";

/** Every locale's pages, bundled: for the game worker (`man`, `--help`) and tests. The desktop uses `lazy.ts`. */
const SOURCES: Record<Locale, Readonly<Record<string, string>>> = { en, "zh-CN": zhCN, "zh-TW": zhTW, ja };

/** Every `en` page in contents order. */
export const pages: readonly Page[] = parsePages(SOURCES.en, "en");

const MANUALS = Object.fromEntries(LOCALES.map((l) => [l, localeManual(pages, l, l === "en" ? pages : parsePages(SOURCES[l], l))])) as Record<Locale, LocaleManual>;

/** Pages written in `locale` (no fallbacks), for checks against the `en` tree. */
export const translated = (locale: Locale): readonly Page[] => MANUALS[locale].translated;

/** Every page in `locale`, in contents order; an untranslated page is the `en` one with `fallback` set. */
export const pagesIn = (locale: Locale): readonly Page[] => MANUALS[locale].pages;

export const page = (slug: string, locale: Locale = "en"): Page | undefined => MANUALS[locale].page(slug);

/** The page for `man <topic>`. */
export const manPage = (topic: string, locale: Locale = "en"): Page | undefined => MANUALS[locale].manPage(topic);

/** Every `man` topic, sorted. */
export const topics: readonly string[] = [...new Set(pages.flatMap((p) => p.topics))].sort();

/** Short help (`<cmd> --help`, `birdc help`) in `locale`. */
export const shortHelp = (command: string, locale: Locale = "en"): string | undefined => MANUALS[locale].shortHelp(command);

/** Pages of `locale` containing every word of `query`, best first. */
export const search = (query: string, locale: Locale = "en"): SearchHit[] => MANUALS[locale].search(query);
