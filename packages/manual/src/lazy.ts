import type { Locale } from "@bgp-tycoon/i18n";
import { localeManual, parsePages, type LocaleManual, type Page } from "./core.ts";

type Module = { SOURCES: Readonly<Record<string, string>> };

/** Each locale's pages as a dynamic import, so a bundler puts every locale in a chunk of its own. */
const SOURCES: Record<Locale, () => Promise<Module>> = {
  en: () => import("./pages/en.gen.ts"),
  "zh-CN": () => import("./pages/zh-CN.gen.ts"),
  "zh-TW": () => import("./pages/zh-TW.gen.ts"),
  ja: () => import("./pages/ja.gen.ts"),
};

const parsed = new Map<Locale, Promise<readonly Page[]>>();
const manuals = new Map<Locale, Promise<LocaleManual>>();

function pagesOf(locale: Locale): Promise<readonly Page[]> {
  let pages = parsed.get(locale);
  if (!pages) parsed.set(locale, (pages = SOURCES[locale]().then((m) => parsePages(m.SOURCES, locale))));
  return pages;
}

/**
 * The manual in `locale`, its pages (and the `en` ones it falls back to) loaded on first use. Every call for a
 * locale returns the same promise, so React's `use` can wait on it.
 */
export function loadManual(locale: Locale): Promise<LocaleManual> {
  let manual = manuals.get(locale);
  if (!manual) {
    manual = Promise.all([pagesOf("en"), pagesOf(locale)]).then(([en, own]) => localeManual(en, locale, own));
    manuals.set(locale, manual);
  }
  return manual;
}
