import { addCatalogue, hasCatalogue, type Locale, type Messages } from "./index.ts";

/** Each catalogue but the built-in `en` as a dynamic import, so a bundler puts every one in a chunk of its own. */
const CATALOGUES: Record<Exclude<Locale, "en">, () => Promise<{ messages: Partial<Messages> }>> = {
  "zh-CN": () => import("./locales/zh-CN.ts"),
  "zh-TW": () => import("./locales/zh-TW.ts"),
  ja: () => import("./locales/ja.ts"),
};

const loading = new Map<Locale, Promise<void>>();

/** Loads and adds `locale`'s catalogue; resolves at once for one already in. A failed load is tried again next call. */
export function loadCatalogue(locale: Locale): Promise<void> {
  if (locale === "en" || hasCatalogue(locale)) return Promise.resolve();
  let load = loading.get(locale);
  if (!load) {
    load = CATALOGUES[locale]().then(
      (m) => addCatalogue(locale, m.messages),
      (e: unknown) => {
        loading.delete(locale);
        throw e;
      },
    );
    loading.set(locale, load);
  }
  return load;
}
