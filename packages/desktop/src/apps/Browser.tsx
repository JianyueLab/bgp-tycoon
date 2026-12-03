import { useState, type ReactNode } from "react";
import { useT } from "../i18n.tsx";
import type { Client, View } from "../rpc.ts";
import { CarrierPortal } from "./browser/CarrierPortal.tsx";
import { DataRoom } from "./browser/DataRoom.tsx";
import { IxPortal } from "./browser/IxPortal.tsx";
import { RirPortal } from "./browser/RirPortal.tsx";
import { SupplierPortal } from "./browser/SupplierPortal.tsx";
import { useLoad } from "./useLoad.ts";

export const HOME = "about:home";
export const RIR_SITE = "portal.rir.example";

export type BrowserClient = Pick<
  Client,
  "suppliersView" | "ixView" | "ixApplyPort" | "ixRequestPeering" | "carrierView" | "carrierOrder" | "dcView" | "financeView" | "registryView" | "rirApply" | "rirReply" | "roaAdd" | "roaRemove" | "routeAdd" | "routeRemove" | "asSetSet" | "scrubbingView" | "orderScrubbing" | "dataRoomView" | "rirAsns" | "asnReturn"
>;

/** What the address bar shows for typed text: lower case, without scheme, path or trailing dot. */
export function normalizeAddress(text: string): string {
  const t = text.trim().toLowerCase();
  if (t === "" || t === HOME) return HOME;
  return t.replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
}

/** Browser app: an address bar, back and home, and the game's sites (RIR, transit suppliers, IX, long-haul carriers, the M7 data room). */
export function Browser({ client, view, url = HOME }: { client: BrowserClient; view: View | null; url?: string | undefined }) {
  const t = useT();
  const [history, setHistory] = useState<string[]>([normalizeAddress(url)]);
  const [typed, setTyped] = useState<string | null>(null);
  const suppliers = useLoad(() => client.suppliersView(), view).data ?? [];
  const ix = useLoad(() => client.ixView(), view).data;
  const carriers = useLoad(() => client.carrierView(), view).data ?? [];
  const room = useLoad(() => client.dataRoomView(), view).data ?? null;
  const current = history.at(-1)!;
  const go = (address: string) => {
    const a = normalizeAddress(address);
    setTyped(null);
    if (a !== current) setHistory([...history, a]);
  };
  const bookmarks = [
    { site: RIR_SITE, title: t("browser.rirBookmark") },
    ...suppliers.map((s) => ({ site: s.site, title: t("browser.supplierBookmark", { name: s.name, asn: s.asn }) })),
    ...(ix ? [{ site: ix.site, title: t("ix.portal", { name: ix.name }) }] : []),
    ...carriers.map((c) => ({ site: c.site, title: t("browser.carrierBookmark", { name: c.name }) })),
    ...(room ? [{ site: room.site, title: t("dataroom.bookmark", { name: room.name }) }] : []),
  ];
  const supplier = suppliers.find((s) => s.site === current);
  const carrier = carriers.find((c) => c.site === current);
  let page: ReactNode;
  if (current === HOME)
    page = (
      <article className="site site-home" aria-label={t("browser.bookmarks")}>
        <h3>{t("browser.bookmarks")}</h3>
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
  else if (ix && current === ix.site) page = <IxPortal client={client} view={view} />;
  else if (carrier) page = <CarrierPortal key={carrier.site} client={client} view={view} carrier={carrier} />;
  else if (room && current === room.site) page = <DataRoom room={room} />;
  else
    page = (
      <article className="site site-error" aria-label={t("browser.notFound")}>
        <h3>{t("browser.notFound")}</h3>
        <p>
          {t("browser.notFoundText", { address: current })}{" "}
          <button type="button" className="link" onClick={() => go(HOME)}>
            {t("browser.openBookmarks")}
          </button>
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
          {t("browser.back")}
        </button>
        <button type="button" onClick={() => go(HOME)}>
          {t("browser.home")}
        </button>
        <input className="address" aria-label={t("browser.address")} value={typed ?? current} onChange={(e) => setTyped(e.target.value)} spellCheck={false} />
        <button type="submit">{t("browser.go")}</button>
      </form>
      <div className="app-scroll browser-page">{page}</div>
    </div>
  );
}
