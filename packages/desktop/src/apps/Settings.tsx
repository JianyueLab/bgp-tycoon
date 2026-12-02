import { FONT_MAX, FONT_MIN, SCALES, type Settings as S } from "../settings.ts";

export function Settings({ settings, onChange }: { settings: S; onChange: (s: S) => void }) {
  return (
    <form className="settings" onSubmit={(e) => e.preventDefault()}>
      <fieldset>
        <legend>Display</legend>
        <label>
          Scale{" "}
          <select value={settings.scale} onChange={(e) => onChange({ ...settings, scale: Number(e.target.value) })}>
            {SCALES.map((s) => (
              <option key={s} value={s}>
                {s * 100}%
              </option>
            ))}
          </select>
        </label>
        <label>
          Font size{" "}
          <input type="number" min={FONT_MIN} max={FONT_MAX} value={settings.fontSize} onChange={(e) => onChange({ ...settings, fontSize: Number(e.target.value) })} />
          px
        </label>
      </fieldset>
    </form>
  );
}
