import { describe, expect, test } from "bun:test";
import { insertRun, leaderboard, openDb, type RunRow } from "./db.ts";

function run(over: Partial<RunRow>): RunRow {
  return {
    date: "2026-12-01",
    simVersion: "1",
    nickname: "alice",
    score: 100,
    claimedScore: 100,
    hash: "deadbeef",
    endReason: "time",
    actionsCount: 3,
    ipHash: "0123456789abcdef",
    createdAt: 1000,
    ...over,
  };
}

describe("db", () => {
  test("round trip", () => {
    const db = openDb(":memory:");
    const id = insertRun(db, run({}));
    expect(id).toBeGreaterThan(0);
    const row = db.query("SELECT * FROM runs WHERE id = ?").get(id) as Record<string, unknown>;
    expect(row).toMatchObject({
      date: "2026-12-01",
      sim_version: "1",
      nickname: "alice",
      score: 100,
      claimed_score: 100,
      hash: "deadbeef",
      end_reason: "time",
      actions_count: 3,
      ip_hash: "0123456789abcdef",
      created_at: 1000,
    });
    expect(leaderboard(db, "2026-12-01", "1")).toEqual([
      { rank: 1, nickname: "alice", score: 100, endReason: "time", submittedAt: 1000 },
    ]);
  });

  test("best score per nickname, ties by earliest submission", () => {
    const db = openDb(":memory:");
    insertRun(db, run({ nickname: "alice", score: 50, createdAt: 1 }));
    insertRun(db, run({ nickname: "alice", score: 200, createdAt: 2, endReason: "bankrupt" }));
    insertRun(db, run({ nickname: "alice", score: 200, createdAt: 3 }));
    insertRun(db, run({ nickname: "bob", score: 300, createdAt: 5 }));
    insertRun(db, run({ nickname: "carol", score: 300, createdAt: 4 }));
    expect(leaderboard(db, "2026-12-01", "1")).toEqual([
      { rank: 1, nickname: "carol", score: 300, endReason: "time", submittedAt: 4 },
      { rank: 2, nickname: "bob", score: 300, endReason: "time", submittedAt: 5 },
      { rank: 3, nickname: "alice", score: 200, endReason: "bankrupt", submittedAt: 2 },
    ]);
  });

  test("top 100", () => {
    const db = openDb(":memory:");
    for (let i = 0; i < 120; i++) insertRun(db, run({ nickname: `p${i}`, score: i, createdAt: i }));
    const lb = leaderboard(db, "2026-12-01", "1");
    expect(lb.length).toBe(100);
    expect(lb[0]).toMatchObject({ rank: 1, nickname: "p119", score: 119 });
    expect(lb[99]).toMatchObject({ rank: 100, nickname: "p20", score: 20 });
  });

  test("filtered by date and sim version", () => {
    const db = openDb(":memory:");
    insertRun(db, run({ nickname: "a" }));
    insertRun(db, run({ nickname: "b", date: "2026-12-02" }));
    insertRun(db, run({ nickname: "c", simVersion: "2" }));
    expect(leaderboard(db, "2026-12-01", "1").map((e) => e.nickname)).toEqual(["a"]);
    expect(leaderboard(db, "2026-12-02", "1").map((e) => e.nickname)).toEqual(["b"]);
    expect(leaderboard(db, "2026-12-01", "2").map((e) => e.nickname)).toEqual(["c"]);
  });
});
