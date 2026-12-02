import { useState, type ReactNode } from "react";
import type { Client, View } from "../rpc.ts";
import { IxPortal } from "./browser/IxPortal.tsx";
import { RirPortal } from "./browser/RirPortal.tsx";
import { SupplierPortal } from "./browser/SupplierPortal.tsx";
import { useLoad } from "./useLoad.ts";

export const HOME = "about:home";
export const RIR_SITE = "portal.rir.example";

export type BrowserClient = Pick<
  Client,
  "suppliersView" | "ixView" | "financeView" | "registryView" | "rirApply" | "rirReply" | "roaAdd" | "roaRemove" | "routeAdd" | "routeRemove" | "asSetSet"
>;

/** What the address bar shows for typed text: lower case, without scheme, path or trailing dot. */
export function normalizeAddress(text: string): string {
  const t = text.trim().toLowerCase();
  if (t === "" || t === HOME) return HOME;
  return t.replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
}

/** Browser app: an address bar, back and home, and the game's three kinds of site (RIR, transit suppliers, IX). */
export function Browser({ client, view, url = HOME }: { client: BrowserClient; view: View | null; url?: string | undefined }) {
  const [history, setHistory] = useState<string[]>([normalizeAddress(url)]);
  const [typed, setTyped] = useState<string | null>(null);
  const suppliers = useLoad(() => client.suppliersView(), view).data ?? [];
  const ix = useLoad(() => client.ixView(), view).data;
  const current = history.at(-1)!;
  const go = (address: string) => {
    const a = normalizeAddress(address);
    setTyped(null);
    if (a !== current) setHistory([...history, a]);
  };
  const bookmarks = [
    { site: RIR_SITE, title: "RIR portal: addresses, ROAs, IRR" },
    ...suppliers.map((s) => ({ site: s.site, title: `${s.name} customer portal (AS${s.asn})` })),
    ...(ix ? [{ site: ix.site, title: `${ix.name} member portal` }] : []),
  ];
  const supplier = suppliers.find((s) => s.site === current);
  let page: ReactNode;
  if (current === HOME)
    page = (
      <article className="site site-home" aria-label="Bookmarks">
        <h3>Bookmarks</h3>
        <ul className="bookmarks">
          {bookmarks.map((b) => (
            <li key={b.site}>
              <button type="button" className="link" onClick={() => go(b.site)}>
                {b.site}
              </button>{" "}
              <span className="muted">{b.title}</span>
            </li>
          ))}
        </ul>
      </article>
    );
  else if (current === RIR_SITE) page = <RirPortal client={client} view={view} />;
  else if (supplier) page = <SupplierPortal key={supplier.site} client={client} view={view} supplier={supplier} />;
  else if (ix && current === ix.site) page = <IxPortal ix={ix} />;
  else
    page = (
      <article className="site site-error" aria-label="Server not found">
        <h3>Server not found</h3>
        <p>
          The browser cannot find <code>{current}</code>. Check the address, or open one of the{" "}
          <button type="button" className="link" onClick={() => go(HOME)}>
            bookmarks
          </button>
          .
        </p>
      </article>
    );

  return (
    <div className="browser app-col">
      <form
        className="app-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          go(typed ?? current);
        }}
      >
        <button type="button" disabled={history.length < 2} onClick={() => setHistory(history.slice(0, -1))}>
          Back
        </button>
        <button type="button" onClick={() => go(HOME)}>
          Home
        </button>
        <input className="address" aria-label="Address" value={typed ?? current} onChange={(e) => setTyped(e.target.value)} spellCheck={false} />
        <button type="submit">Go</button>
      </form>
      <div className="app-scroll browser-page">{page}</div>
    </div>
  );
}
