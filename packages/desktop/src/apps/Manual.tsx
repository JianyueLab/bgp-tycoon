import type { MessageKey } from "@bgp-tycoon/i18n";
import { MANUAL_HOME, resolveLink, SECTIONS, type Section } from "@bgp-tycoon/manual/core";
import { loadManual } from "@bgp-tycoon/manual/lazy";
import { use, useDeferredValue, useEffect, useRef, useState } from "react";
import { useT } from "../i18n.tsx";
import { Inline, Markdown } from "./manual/markdown.tsx";

const SECTION_TEXT: Record<Section, MessageKey> = {
  "Getting started": "manualApp.section.gettingStarted",
  Apps: "manualApp.section.apps",
  "BIRD reference": "manualApp.section.bird",
  "networkd reference": "manualApp.section.networkd",
  "vendor-x reference": "manualApp.section.vendorx",
  "Command reference": "manualApp.section.commands",
  Concepts: "manualApp.section.concepts",
  Business: "manualApp.section.business",
  Datacenter: "manualApp.section.datacenter",
  Datasheets: "manualApp.section.datasheets",
};

interface At {
  slug: string;
  anchor: string | null;
}

/**
 * Manual app: contents by section or search results on the left, the rendered page on the right.
 * `slug`/`anchor` pick the page (Help buttons); a new `nav` value navigates there again.
 */
export function Manual({ slug = MANUAL_HOME, anchor = null, nav = "" }: { slug?: string; anchor?: string | null; nav?: string }) {
  const t = useT();
  // A locale's pages load on first use; after a language switch the old ones stay up until the new ones are in.
  const manual = use(loadManual(useDeferredValue(t.locale)));
  const [at, setAt] = useState<At>({ slug, anchor });
  const [back, setBack] = useState<At[]>([]);
  const [query, setQuery] = useState("");
  const article = useRef<HTMLElement>(null);
  const current = manual.page(at.slug);

  const go = (to: At) => {
    if (to.slug === at.slug && to.anchor === at.anchor) return;
    setBack((b) => [...b, at]);
    setAt(to);
  };

  useEffect(() => go({ slug, anchor }), [slug, anchor, nav]);

  useEffect(() => {
    const el = article.current;
    if (!el) return;
    const target = at.anchor ? el.querySelector(`[data-anchor="${at.anchor}"]`) : null;
    if (target) target.scrollIntoView?.({ block: "start" });
    else el.scrollTop = 0;
  }, [at]);

  const onLink = (href: string) => {
    const to = resolveLink(href, at.slug);
    if (to) go(to);
  };
  const goBack = () => {
    const prev = back.at(-1);
    if (!prev) return;
    setBack(back.slice(0, -1));
    setAt(prev);
  };
  const pick = (s: string) => go({ slug: s, anchor: null });
  const hits = query.trim() ? manual.search(query) : null;

  return (
    <div className="manual">
      <div className="app-toolbar">
        <button type="button" onClick={goBack} disabled={back.length === 0}>
          {t("manualApp.back")}
        </button>
        <input type="search" aria-label={t("manualApp.searchLabel")} placeholder={t("manualApp.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="manual-main">
        {hits ? (
          <nav className="manual-nav" aria-label={t("manualApp.results")}>
            {hits.length === 0 && <p className="muted">{t("manualApp.noMatch")}</p>}
            <ul>
              {hits.map((h) => (
                <li key={h.page.slug}>
                  <button type="button" className="link" aria-current={h.page.slug === at.slug ? "page" : undefined} onClick={() => pick(h.page.slug)}>
                    {h.page.title}
                  </button>
                  <small>
                    {/* The snippet is a raw source line: drop list and table markers, render the inline markup. */}
                    <Inline text={h.snippet.replace(/^(\d+\.|[-*|])\s*/, "").replace(/\|/g, " ")} onLink={onLink} />
                  </small>
                </li>
              ))}
            </ul>
          </nav>
        ) : (
          <nav className="manual-nav" aria-label={t("manualApp.contents")}>
            {SECTIONS.map((section) => (
              <section key={section}>
                <h3>{t(SECTION_TEXT[section])}</h3>
                <ul>
                  {manual.pages
                    .filter((p) => p.section === section)
                    .map((p) => (
                      <li key={p.slug}>
                        <button type="button" className="link" aria-current={p.slug === at.slug ? "page" : undefined} onClick={() => pick(p.slug)}>
                          {p.title}
                        </button>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </nav>
        )}
        <article className="manual-page" ref={article} aria-label={current?.title ?? t("manualApp.page")}>
          {current ? (
            <>
              <h1>{current.title}</h1>
              {current.topics.length > 0 && <p className="muted">man {current.topics.join(", ")}</p>}
              {current.fallback && (
                <p className="manual-fallback" role="note">
                  {t("manual.fallback")}
                </p>
              )}
              <Markdown source={current.body} onLink={onLink} />
            </>
          ) : (
            <p>{t("manualApp.noPage", { slug: at.slug })}</p>
          )}
        </article>
      </div>
    </div>
  );
}
