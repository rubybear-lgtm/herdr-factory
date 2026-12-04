import { must, sh } from "./sh.ts";
import type { Forge, Pr } from "./types.ts";

const FIELDS = "number,state,headRefOid,baseRefName";
interface Raw { number: number; state: Pr["state"]; headRefOid: string; baseRefName: string }
const pr = (r: Raw): Pr => ({ number: r.number, state: r.state, headSha: r.headRefOid, base: r.baseRefName });

export class GitHub implements Forge {
  async findPr(repo: string, branch: string) {
    const list = JSON.parse(await must(["gh", "pr", "list", "--head", branch, "--state", "all", "--json", FIELDS], repo)) as Raw[];
    return list[0] ? pr(list[0]) : null;
  }
  async openPr(repo: string, branch: string, base: string, title: string, body: string) {
    await must(["gh", "pr", "create", "--head", branch, "--base", base, "--title", title, "--body", body], repo);
    const made = await this.findPr(repo, branch);
    if (!made) throw new Error("pull request was not created");
    return made;
  }
  async ci(repo: string, sha: string, number: number) {
    const view = JSON.parse(await must(["gh", "pr", "view", String(number), "--json", "headRefOid,statusCheckRollup"], repo)) as
      { headRefOid: string; statusCheckRollup: { status?: string; conclusion?: string; state?: string }[] };
    if (view.headRefOid !== sha || view.statusCheckRollup.length === 0) return "pending" as const;
    let pending = false;
    for (const c of view.statusCheckRollup) {
      const word = c.state ?? (c.status === "COMPLETED" ? c.conclusion : "PENDING");
      if (word === "PENDING" || word === "EXPECTED") pending = true;
      else if (!["SUCCESS", "NEUTRAL", "SKIPPED"].includes(word ?? "")) return "fail" as const;
    }
    return pending ? "pending" as const : "pass" as const;
  }
  async merge(repo: string, number: number, sha: string) {
    const r = await sh(["gh", "pr", "merge", String(number), "--squash", "--match-head-commit", sha], repo);
    if (r.code !== 0) throw new Error(`merge refused: ${r.err || r.out}`);
  }
}
