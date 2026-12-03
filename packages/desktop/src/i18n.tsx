import { formatDay, formatMoney, formatNumber, isMessageKey, render, t, type Locale, type MessageKey, type Params, type Text } from "@bgp-tycoon/i18n";
import { createContext, useContext } from "react";

/** The desktop's locale (spec §10); components render outside a provider in English. */
export const LocaleContext = createContext<Locale>("en");

/** Messages, stored game text and numbers in the current locale. */
export interface Translator {
  (key: MessageKey, params?: Params): string;
  locale: Locale;
  text(text: Text): string;
  money(n: number): string;
  number(n: number): string;
  day(day: number): string;
}

const translators = new Map<Locale, Translator>();

/** One translator per locale, so its identity changes only when the locale does. */
export function translator(locale: Locale): Translator {
  let tr = translators.get(locale);
  if (!tr) {
    tr = Object.assign((key: MessageKey, params?: Params) => t(locale, key, params), {
      locale,
      text: (x: Text) => render(locale, x),
      money: (n: number) => formatMoney(locale, n),
      number: (n: number) => formatNumber(locale, n),
      day: (d: number) => formatDay(locale, d),
    });
    translators.set(locale, tr);
  }
  return tr;
}

export const useT = (): Translator => translator(useContext(LocaleContext));

/** A window's title in the current locale: launcher apps by name, others (the editor's file — host) as stored. */
export function windowTitle(t: Translator, w: { app: string; title: string }): string {
  const key = `app.${w.app}`;
  return w.app !== "editor" && isMessageKey(key) ? t(key) : w.title;
}
