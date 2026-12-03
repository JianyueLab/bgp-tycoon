import { isLocale, LOCALE_NAMES, LOCALES, type Locale } from "@bgp-tycoon/i18n";
import pkg from "../../package.json" with { type: "json" };
import { useT } from "../i18n.tsx";
import { FONT_MAX, FONT_MIN, SCALES, type Settings as S } from "../settings.ts";

export function Settings({ settings, onChange, locale, onLocale }: { settings: S; onChange: (s: S) => void; locale: Locale; onLocale: (l: Locale) => void }) {
  const t = useT();
  return (
    <form className="settings" onSubmit={(e) => e.preventDefault()}>
      <fieldset>
        <legend>{t("settings.display")}</legend>
        <label>
          {t("settings.scale")}{" "}
          <select value={settings.scale} onChange={(e) => onChange({ ...settings, scale: Number(e.target.value) })}>
            {SCALES.map((s) => (
              <option key={s} value={s}>
                {s * 100}%
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("settings.fontSize")}{" "}
          <input type="number" min={FONT_MIN} max={FONT_MAX} value={settings.fontSize} onChange={(e) => onChange({ ...settings, fontSize: Number(e.target.value) })} />
          {t("settings.px")}
        </label>
      </fieldset>
      <fieldset>
        <legend>{t("settings.language")}</legend>
        <label>
          {t("settings.languageLabel")}{" "}
          <select value={locale} onChange={(e) => isLocale(e.target.value) && onLocale(e.target.value)}>
            {LOCALES.map((l) => (
              <option key={l} value={l} lang={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      <fieldset>
        <legend>{t("settings.game")}</legend>
        <label>
          <input type="checkbox" checked={settings.confirmEndDay} onChange={(e) => onChange({ ...settings, confirmEndDay: e.target.checked })} />
          {t("settings.confirmEndDay")}
        </label>
      </fieldset>
      <p className="settings-version">BGP Tycoon v{pkg.version}</p>
    </form>
  );
}
