import { describe, expect, test } from "bun:test";
import { english } from "@bgp-tycoon/i18n";
import { decodeState } from "../codec.ts";
import { portSpec } from "../dc/catalogue.ts";
import { storyHint } from "../hints.ts";
import { m2Done } from "../playkit.ts";
import type { GameState } from "../state.ts";
import { freeSfpPort } from "./story.ts";

/** After M2, with an optic in every SFP+ port of every racked router: nothing left for a chapter's port. */
function full(): GameState {
  const s = decodeState(m2Done(11).save());
  for (const d of s.dc.devices) {
    if (d.rack === null) continue;
    for (const p of d.ports) if (portSpec(d.model, p.name)?.type === "SFP+") p.optic = "SFP+-10G-LR";
  }
  return s;
}

describe("chapter references when every port is taken", () => {
  test("a free port is found while one exists", () => {
    const s = decodeState(m2Done(11).save());
    const at = freeSfpPort(s)!;
    const d = s.dc.devices.find((x) => x.id === at.dev)!;
    expect(d.ports.find((p) => p.name === at.iface)!.optic).toBeNull();
  });

  for (const id of ["ix-apply", "city-core", "city-dual", "ch7-interconnect", "ch7-local-as", "ch7-backbone"]) {
    test(`${id} says to rack another router instead of naming a port in use`, () => {
      const s = full();
      expect(freeSfpPort(s)).toBeNull();
      const h = storyHint(s, id);
      expect(english(h.approach)).toContain("Buy another\nrouter in the Catalogue");
      expect(h.manual).toContain("second-router.md#1-order-the-hardware");
      const ref = english(h.snippet);
      expect(ref).toStartWith(`No free SFP+ port on ${s.names.routers.join(", ")}.`);
      expect(ref).not.toMatch(/\beth\d+\b/);
    });
  }
});
