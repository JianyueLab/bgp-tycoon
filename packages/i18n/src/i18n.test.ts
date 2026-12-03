import { expect, test } from "bun:test";
import { formatNodes, parse, placeholders } from "./format.ts";
import { CATALOGUES } from "./all.ts";
import { detectLocale, en, english, errorMessage, formatMoney, isText, LOCALES, t, template, TextError, tx, type MessageKey } from "./index.ts";

const plain = {
  locale: "en",
  value: (v: unknown) => String(v),
  number: (n: number) => n.toLocaleString("en-US"),
  money: (n: number) => `$${n}`,
  list: (items: string[]) => items.join(" & "),
};
const fmt = (src: string, params: Record<string, unknown> = {}) => formatNodes(parse(src), params, plain);

test("placeholders, typed args, plural and select", () => {
  expect(fmt("Hello {name}, AS{asn}", { name: "Dana", asn: 64500 })).toBe("Hello Dana, AS64500");
  expect(fmt("{n, number} Mbps for {p, money}", { n: 12000, p: 5 })).toBe("12,000 Mbps for $5");
  expect(fmt("{xs, list} / {xs, lines}", { xs: ["a", "b"] })).toBe("a & b / a\nb");
  const pl = "{n, plural, =0 {none} one {# day} other {# days}}";
  expect([0, 1, 2].map((n) => fmt(pl, { n }))).toEqual(["none", "1 day", "2 days"]);
  expect(fmt("{k, select, a {Alpha {x}} other {Other}}", { k: "a", x: 1 })).toBe("Alpha 1");
  expect(fmt("{k, select, a {Alpha} other {Other}}", { k: "z" })).toBe("Other");
  expect(fmt("missing {gone}")).toBe("missing {gone}");
  expect([...placeholders("{a} {n, plural, one {# {b}} other {{c}}}")]).toEqual(["a", "n", "b", "c"]);
});

test("malformed templates throw", () => {
  for (const bad of ["{", "}", "{n, plural, one {x}}", "{n, plural}", "{}", "{a b, c, d}"]) expect(() => parse(bad)).toThrow();
});

test("every en template parses", () => {
  for (const [key, src] of Object.entries(en)) expect(() => parse(src), key).not.toThrow();
});

test("translations use known keys and the en placeholders", () => {
  for (const locale of LOCALES) {
    for (const [key, src] of Object.entries(CATALOGUES[locale])) {
      expect(Object.hasOwn(en, key), `${locale} ${key}`).toBe(true);
      expect([...placeholders(src!)].sort(), `${locale} ${key}`).toEqual([...placeholders(en[key as MessageKey])].sort());
    }
  }
});

test("a missing translation falls back to en", () => {
  for (const locale of LOCALES) if (!CATALOGUES[locale]["common.day"]) expect(template(locale, "common.day")).toBe(en["common.day"]);
  expect(t("en", "common.day", { day: 12 })).toBe("Day 12");
});

test("only en is built in; another catalogue renders once loaded", () => {
  // A fresh process: the test preload adds every catalogue to this one.
  const script = `
    import { hasCatalogue, t } from "./index.ts";
    import { loadCatalogue } from "./lazy.ts";
    const before = [hasCatalogue("ja"), t("ja", "settings.language")];
    const load = loadCatalogue("ja");
    if (loadCatalogue("ja") !== load) throw new Error("two loads");
    await load;
    console.log(JSON.stringify([...before, hasCatalogue("ja"), t("ja", "settings.language"), hasCatalogue("zh-CN")]));
  `;
  const run = Bun.spawnSync([process.execPath, "--eval", script], { cwd: import.meta.dir });
  expect(run.stderr.toString()).toBe("");
  expect(JSON.parse(run.stdout.toString())).toEqual([false, en["settings.language"], true, CATALOGUES.ja["settings.language"], false]);
});

test("Text: nested params render, and validation rejects unknown keys and bad params", () => {
  const text = tx("common.day", { day: tx("common.day", { day: 3 }) });
  expect(english(text)).toBe("Day Day 3");
  expect(isText(text)).toBe(true);
  expect(isText({ key: "common.day" })).toBe(true);
  expect(isText({ key: "no.such" })).toBe(false);
  expect(isText({ key: "common.day", params: { day: null } })).toBe(false);
  expect(isText({ key: "common.day", params: { day: [1, "a", { key: "common.day" }] } })).toBe(true);
  expect(isText({ key: "common.day", extra: 1 })).toBe(false);
  expect(isText("Day 3")).toBe(false);
});

test("money keeps whole dollars whole and rates to cents", () => {
  expect(formatMoney("en", 66227)).toBe("$66,227");
  expect(formatMoney("en", 1.85)).toBe("$1.85");
  expect(formatMoney("en", -500)).toBe("-$500");
});

test("browser languages pick a locale", () => {
  expect(detectLocale(["zh-TW", "en"])).toBe("zh-TW");
  expect(detectLocale(["zh-Hant-HK"])).toBe("zh-TW");
  expect(detectLocale(["zh-Hans-CN"])).toBe("zh-CN");
  expect(detectLocale(["zh"])).toBe("zh-CN");
  expect(detectLocale(["ja-JP"])).toBe("ja");
  expect(detectLocale(["fr-FR", "ja"])).toBe("ja");
  expect(detectLocale(["fr-FR"])).toBe("en");
  expect(detectLocale([])).toBe("en");
});

test("a TextError reads English as its message and renders in any locale, also after crossing the worker as plain data", () => {
  const e = new TextError(tx("error.dc.noRack", { rack: "rack9" }));
  expect(e.message).toBe("no rack rack9");
  expect(errorMessage("en", e)).toBe("no rack rack9");
  expect(errorMessage("en", { text: e.text })).toBe("no rack rack9");
  expect(errorMessage("en", new Error("plain"))).toBe("plain");
});

test("chapter-6 hints name the carrier portal's Order tab and the RIR portal as each locale labels them", () => {
  for (const locale of LOCALES) {
    expect(template(locale, "hint.snippet.city-circuit")).toContain(`→ ${template(locale, "carrier.order")} →`);
    expect(template(locale, "hint.snippet.city-drill")).toContain(`→ ${template(locale, "carrier.order")}`);
    expect(template(locale, "hint.snippet.city-dual").split("\n").find((l) => l.includes("{asSet}"))).toStartWith(template(locale, "hint.snippet.m3-deliver").split("：")[0]!.split(":")[0]!);
  }
});

test("translated chapter-5 hints carry no English words around cache addresses", () => {
  for (const locale of LOCALES) if (locale !== "en") expect(template(locale, "hint.ch5-rov.cache").replace(/\{[^}]*\}/g, "")).not.toContain("port");
});

test("chapter-4 hints name the IX portal's tabs and buttons as each locale labels them", () => {
  for (const locale of LOCALES) {
    expect(template(locale, "hint.snippet.ix-apply")).toContain(`→ ${template(locale, "ix.ports")}\n`);
    expect(template(locale, "hint.snippet.ix-apply")).toContain(`→ ${template(locale, "ix.apply")}`);
    expect(template(locale, "hint.ix-apply")).toContain(template(locale, "ix.ports"));
    expect(template(locale, "hint.ix-bilateral")).toContain(template(locale, "ix.members"));
    expect(template(locale, "hint.snippet.ix-bilateral")).toContain(`→ ${template(locale, "ix.members")} → ${template(locale, "ix.request")}\n`);
    if (locale !== "en") expect(t(locale, "ix.policyValue", { policy: "open" })).not.toBe("open");
  }
});
