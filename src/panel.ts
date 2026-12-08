import { existsSync } from "node:fs";
import { join } from "node:path";

export interface CheckItem { ok: boolean; text: string }
export interface CheckRun { at: number; passed: number; failed: number; items: CheckItem[] }

// Reads the `ok:` / `FAIL:` lines and the `N passed, M failed` total the docker/check-*.sh scripts print.
// A script that printed no total (it crashed early) is counted from its lines, and a silent one fails.
export function parseChecks(output: string, at = Date.now()): CheckRun {
  const items: CheckItem[] = [];
  let totals: [number, number] | null = null;
  for (const line of output.split("\n")) {
    const item = /^(ok|FAIL):\s*(.*?)\s*$/.exec(line);
    if (item) { items.push({ ok: item[1] === "ok", text: item[2]! }); continue; }
    const t = /^\s*(\d+) passed, (\d+) failed\s*$/.exec(line);
    if (t) totals = [Number(t[1]), Number(t[2])];
  }
  if (!totals && !items.length) items.push({ ok: false, text: "the check printed no results" });
  const [passed, failed] = totals ?? [items.filter(i => i.ok).length, items.filter(i => !i.ok).length];
  return { at, passed, failed, items };
}

// null: the agent has no line in the last run, so it has not been checked.
export function agentSignedIn(run: CheckRun, agent: string): boolean | null {
  return run.items.find(i => i.text === agent || i.text.startsWith(`${agent} `))?.ok ?? null;
}

// Repos the factory may run unattended, with the job id prefix each one uses.
export const JOB_PREFIX: Record<string, string> = { "factory-sandbox": "SBX", "herdr-factory": "HF" };

// One above the highest `<PREFIX>-<n>` in the store.
export function nextJobId(prefix: string, ids: readonly string[]): string {
  const re = new RegExp(`^${prefix}-(\\d+)$`, "i");
  const top = Math.max(0, ...ids.map(id => Number(re.exec(id)?.[1] ?? 0)));
  return `${prefix}-${top + 1}`;
}

export interface RepoChoice { name: string; folder: string; nextId: string }

// Each allowed repo whose folder exists under <dev>/<repo name>.
export function repoChoices(allowed: Iterable<string>, dev: string, ids: readonly string[], exists = existsSync): RepoChoice[] {
  const out: RepoChoice[] = [];
  for (const full of allowed) {
    const name = full.split("/")[1]!, folder = join(dev, name), prefix = JOB_PREFIX[name];
    if (prefix && exists(folder)) out.push({ name, folder, nextId: nextJobId(prefix, ids) });
  }
  return out;
}
