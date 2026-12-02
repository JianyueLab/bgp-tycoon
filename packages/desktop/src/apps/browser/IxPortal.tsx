import { useState } from "react";
import type { IxView } from "../../rpc.ts";
import { formatCash } from "../../wm/MenuBar.tsx";
import { Site } from "./Site.tsx";

const SECTIONS = ["Members", "Route servers", "Ports", "Peering requests"] as const;
type Section = (typeof SECTIONS)[number];

/** `my.<ix>.net`: the IX member portal: members, route servers, port prices and peering requests (read-only). */
export function IxPortal({ ix }: { ix: IxView }) {
  const [section, setSection] = useState<Section>("Members");
  return (
    <Site name={`${ix.name} member portal`} tagline={ix.member ? "Member" : "Guest: you have no port yet"} theme="ix" sections={SECTIONS} section={section} onSection={setSection}>
      {section === "Members" && (
        <table className="grid" aria-label="Members">
          <thead>
            <tr>
              <th>Member</th>
              <th>AS</th>
              <th>Peering policy</th>
              <th>Route server</th>
              <th>IPv4</th>
              <th>IPv6</th>
            </tr>
          </thead>
          <tbody>
            {ix.members.map((m) => (
              <tr key={m.asn}>
                <td>{m.name}</td>
                <td>AS{m.asn}</td>
                <td>{m.policy}</td>
                <td>{m.routeServer ? "yes" : "no"}</td>
                <td>{m.v4}</td>
                <td>{m.v6}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {section === "Route servers" && (
        <>
          <table className="grid" aria-label="Route servers">
            <thead>
              <tr>
                <th>Route server</th>
                <th>AS</th>
                <th>IPv4</th>
                <th>IPv6</th>
              </tr>
            </thead>
            <tbody>
              {ix.routeServers.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td>
                  <td>AS{r.asn}</td>
                  <td>{r.v4}</td>
                  <td>{r.v6}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Peering LAN {ix.peeringLan4} and {ix.peeringLan6}. The route servers do not add their AS to the path. They accept from each member only prefixes with a matching IRR
            route object whose origin is the member's AS or in its as-set, and drop RPKI-invalid routes.
          </p>
        </>
      )}
      {section === "Ports" && (
        <>
          <table className="grid" aria-label="Port prices">
            <thead>
              <tr>
                <th>Port</th>
                <th className="num">Setup</th>
                <th className="num">Monthly</th>
              </tr>
            </thead>
            <tbody>
              {ix.ports.map((p) => (
                <tr key={p.speed}>
                  <td>{p.speed}</td>
                  <td className="num">{formatCash(p.setup)}</td>
                  <td className="num">{formatCash(p.monthly)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Port applications are handled by the {ix.name} membership team; this portal does not take them yet.</p>
        </>
      )}
      {section === "Peering requests" &&
        (ix.requests.length === 0 ? (
          <p className="muted">No peering requests.</p>
        ) : (
          <>
            <table className="grid" aria-label="Peering requests">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>From</th>
                  <th>AS</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {ix.requests.map((r, i) => (
                  <tr key={i}>
                    <td>day {r.day}</td>
                    <td>{r.name}</td>
                    <td>AS{r.asn}</td>
                    <td>{ix.member ? "pending" : "needs an IX port"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">To peer with a member, you need a port on the exchange. Until then the requests stay open.</p>
          </>
        ))}
    </Site>
  );
}
