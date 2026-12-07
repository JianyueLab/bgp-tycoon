import { describe, expect, test } from "bun:test";
import type { AsPathPattern, Policy } from "./config.ts";
import { matchAsPath, type PolicyRoute } from "./filter.ts";
import { runPolicy } from "./policy.ts";
import type { BgpAttrs } from "./route.ts";
import { pfx } from "./scenarios/lab.ts";

function route(prefix: string, attrs: Partial<BgpAttrs> = {}, source: PolicyRoute["source"] = "bgp"): PolicyRoute {
  return {
    prefix: pfx(prefix),
    source,
    attrs: { asPath: [], origin: "igp", localPref: 100, med: null, communities: [], largeCommunities: [], nextHop: null, originatorId: null, clusterList: [], ...attrs },
  };
}

const asn = (n: number) => ({ kind: "asn", asn: n }) as const;
const any = { kind: "any" } as const;
const one = { kind: "one" } as const;

describe("AS path patterns", () => {
  const cases: [AsPathPattern, number[], boolean][] = [
    [[any, asn(64600), any], [64600], true],
    [[any, asn(64600), any], [1, 64600, 2], true],
    [[any, asn(64600), any], [1, 2], false],
    [[asn(64600), any], [64600, 1], true],
    [[asn(64600), any], [1, 64600], false],
    [[any, asn(64600)], [1, 64600], true],
    [[], [], true],
    [[], [1], false],
    [[any], [], true],
    [[one], [5], true],
    [[one], [], false],
    [[one, one], [5], false],
    [[asn(1), one, asn(3)], [1, 2, 3], true],
  ];
  for (const [pattern, path, want] of cases) {
    test(`${JSON.stringify(pattern)} ~ [${path}] = ${want}`, () => expect(matchAsPath(pattern, path)).toBe(want));
  }
});

describe("runPolicy", () => {
  test("all and none", () => {
    expect(runPolicy({ kind: "all" }, route("10.0.0.0/8"))).toBe(true);
    expect(runPolicy({ kind: "none" }, route("10.0.0.0/8"))).toBe(false);
  });

  test("prefix sets with ranges, first terminal rule wins, default applies", () => {
    const policy: Policy = {
      kind: "rules",
      rules: [
        { match: [{ kind: "prefix", set: [{ prefix: pfx("203.0.113.0/24"), ge: 24, le: 24 }], negate: false }], actions: [], terminal: "accept" },
        { match: [{ kind: "prefix", set: [{ prefix: pfx("0.0.0.0/0"), ge: 25, le: 32 }], negate: false }], actions: [], terminal: "reject" },
      ],
      default: "accept",
    };
    expect(runPolicy(policy, route("203.0.113.0/24"))).toBe(true);
    expect(runPolicy(policy, route("203.0.113.0/25"))).toBe(false);
    expect(runPolicy(policy, route("192.0.2.0/24"))).toBe(true);
    expect(runPolicy({ ...policy, default: "reject" }, route("192.0.2.0/24"))).toBe(false);
  });

  test("actions accumulate across non-terminal rules", () => {
    const policy: Policy = {
      kind: "rules",
      rules: [
        { match: [], actions: [{ kind: "localPref", value: 50 }, { kind: "med", value: 7 }], terminal: null },
        { match: [{ kind: "asPath", pattern: [asn(64600), any], negate: false }], actions: [{ kind: "localPref", value: 200 }, { kind: "prepend", asn: 64512, count: 2 }], terminal: null },
        { match: [{ kind: "community", values: [[64512, 666]], negate: false }], actions: [], terminal: "reject" },
        { match: [], actions: [{ kind: "communityAdd", value: [64512, 1] }, { kind: "communityAdd", value: [64512, 1] }, { kind: "communityDelete", value: [64600, 9] }], terminal: "accept" },
      ],
      default: "reject",
    };
    const r = route("192.0.2.0/24", { asPath: [64600, 1], communities: [[64600, 9], [64600, 10]] });
    expect(runPolicy(policy, r)).toBe(true);
    expect(r.attrs).toMatchObject({ localPref: 200, med: 7, asPath: [64512, 64512, 64600, 1], communities: [[64600, 10], [64512, 1]] });

    const other = route("192.0.2.0/24", { asPath: [64700] });
    expect(runPolicy(policy, other)).toBe(true);
    expect(other.attrs.localPref).toBe(50);

    expect(runPolicy(policy, route("192.0.2.0/24", { communities: [[64512, 666]] }))).toBe(false);
  });

  test("large communities: wildcard match, add once, delete, negate", () => {
    const policy: Policy = {
      kind: "rules",
      rules: [
        { match: [{ kind: "largeCommunity", values: [[207257, 666, null]], negate: false }], actions: [], terminal: "reject" },
        { match: [{ kind: "largeCommunity", values: [[null, 1, 1]], negate: true }], actions: [{ kind: "largeCommunityAdd", value: [207257, 100, 0] }, { kind: "largeCommunityAdd", value: [207257, 100, 0] }], terminal: null },
        { match: [], actions: [{ kind: "largeCommunityDelete", value: [25834, 9, 9] }], terminal: "accept" },
      ],
      default: "reject",
    };
    expect(runPolicy(policy, route("192.0.2.0/24", { largeCommunities: [[207257, 666, 25834]] }))).toBe(false);
    const r = route("192.0.2.0/24", { largeCommunities: [[25834, 9, 9], [25834, 9, 10]] });
    expect(runPolicy(policy, r)).toBe(true);
    expect(r.attrs.largeCommunities).toEqual([[25834, 9, 10], [207257, 100, 0]]);
    const tagged = route("192.0.2.0/24", { largeCommunities: [[44527, 1, 1]] });
    expect(runPolicy(policy, tagged)).toBe(true);
    expect(tagged.attrs.largeCommunities).toEqual([[44527, 1, 1]]);
    // Standard and large communities are separate attributes.
    expect(runPolicy(policy, route("192.0.2.0/24", { communities: [[207257 & 0xffff, 666]] }))).toBe(true);
  });

  test("negation and source", () => {
    const policy: Policy = {
      kind: "rules",
      rules: [
        { match: [{ kind: "source", source: "static" }, { kind: "prefix", set: [{ prefix: pfx("203.0.113.0/24"), ge: 24, le: 24 }], negate: true }], actions: [], terminal: "reject" },
        { match: [{ kind: "source", source: "static" }], actions: [], terminal: "accept" },
        { match: [{ kind: "community", values: [[1, 1], [2, 2]], negate: true }], actions: [], terminal: "accept" },
      ],
      default: "reject",
    };
    expect(runPolicy(policy, route("203.0.113.0/24", {}, "static"))).toBe(true);
    expect(runPolicy(policy, route("198.18.0.0/15", {}, "static"))).toBe(false);
    expect(runPolicy(policy, route("198.18.0.0/15", {}, "bgp"))).toBe(true);
    expect(runPolicy(policy, route("198.18.0.0/15", { communities: [[2, 2]] }, "bgp"))).toBe(false);
  });
});
