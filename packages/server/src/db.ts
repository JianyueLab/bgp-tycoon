import { Database } from "bun:sqlite";

export interface RunRow {
  date: string;
  simVersion: string;
  nickname: string;
  score: number;
  claimedScore: number;
  hash: string;
  endReason: string;
  actionsCount: number;
  ipHash: string;
  createdAt: number;
}

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  score: number;
  endReason: string;
  submittedAt: number;
}

export const LEADERBOARD_SIZE = 100;

/** Open (or create) the database and apply the schema. */
export function openDb(path: string): Database {
  const db = new Database(path, { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  db.run(`CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    sim_version TEXT NOT NULL,
    nickname TEXT NOT NULL,
    score INTEGER NOT NULL,
    claimed_score INTEGER NOT NULL,
    hash TEXT NOT NULL,
    end_reason TEXT NOT NULL,
    actions_count INTEGER NOT NULL,
    ip_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`);
  db.run("CREATE INDEX IF NOT EXISTS runs_board ON runs (date, sim_version, score DESC)");
  return db;
}

export function insertRun(db: Database, r: RunRow): number {
  const res = db
    .query(
      `INSERT INTO runs (date, sim_version, nickname, score, claimed_score, hash, end_reason, actions_count, ip_hash, created_at)
       VALUES ($date, $simVersion, $nickname, $score, $claimedScore, $hash, $endReason, $actionsCount, $ipHash, $createdAt)`,
    )
    .run({ ...r });
  return Number(res.lastInsertRowid);
}

/** Top entries of one day and sim version: best score per nickname, ties broken by earliest submission. */
export function leaderboard(db: Database, date: string, simVersion: string): LeaderboardEntry[] {
  const rows = db
    .query(
      `SELECT nickname, score, end_reason AS endReason, created_at AS submittedAt FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY nickname ORDER BY score DESC, created_at ASC, id ASC) AS rn
         FROM runs WHERE date = $date AND sim_version = $simVersion
       ) WHERE rn = 1
       ORDER BY score DESC, created_at ASC, id ASC
       LIMIT $limit`,
    )
    .all({ date, simVersion, limit: LEADERBOARD_SIZE }) as Omit<LeaderboardEntry, "rank">[];
  return rows.map((r, i) => ({ rank: i + 1, ...r }));
}
