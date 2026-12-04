import { Database } from "bun:sqlite";
import type { Job } from "./types.ts";

export class Store {
  private db: Database;
  constructor(path: string) {
    this.db = new Database(path, { create: true });
    this.db.run("PRAGMA journal_mode = WAL");
    this.db.run("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL)");
    this.db.run("CREATE TABLE IF NOT EXISTS history (at INTEGER, id TEXT, stage TEXT, note TEXT)");
  }
  get(id: string): Job | null {
    const row = this.db.query<{ data: string }, [string]>("SELECT data FROM jobs WHERE id = ?").get(id);
    return row ? JSON.parse(row.data) as Job : null;
  }
  save(job: Job, note: string) {
    this.db.transaction(() => {
      this.db.run("INSERT INTO jobs VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data", [job.issue.id, JSON.stringify(job)]);
      this.db.run("INSERT INTO history VALUES (?, ?, ?, ?)", [Date.now(), job.issue.id, job.stage, note]);
    })();
  }
  all(): Job[] {
    return this.db.query<{ data: string }, []>("SELECT data FROM jobs").all().map(r => JSON.parse(r.data) as Job);
  }
  history(id: string) {
    return this.db.query<{ at: number; stage: string; note: string }, [string]>("SELECT at, stage, note FROM history WHERE id = ? ORDER BY rowid").all(id);
  }
  close() { this.db.close(); }
}
