import { existsSync } from "node:fs";
import { must, sh } from "./sh.ts";

export const git = (cwd: string, ...args: string[]) => must(["git", ...args], cwd);

export async function ensureBranchTree(repo: string, path: string, branch: string, base: string) {
  if (existsSync(path)) return;
  await git(repo, "worktree", "prune");
  const exists = (await sh(["git", "show-ref", "--verify", "--quiet", `refs/heads/${branch}`], repo)).code === 0;
  await git(repo, "worktree", "add", "-q", ...(exists ? [path, branch] : ["--no-track", "-b", branch, path, `origin/${base}`]));
}

export async function freshTree(repo: string, path: string, sha: string) {
  await dropTree(repo, path);
  await git(repo, "worktree", "add", "-q", "--detach", path, sha);
}

export async function dropTree(repo: string, path: string) {
  if (existsSync(path)) await git(repo, "worktree", "remove", "--force", path);
  await git(repo, "worktree", "prune");
}

const GUARDS = /(^|\/)(factory\.toml|\.github\/.*|\.githooks\/.*|eslint\.config\.\w+|\.eslintrc.*|phpstan\.neon|phpunit.*\.xml|pint\.json|tsconfig.*\.json|package\.json|composer\.json|.*playwright\.config\.\w+)$/;
const TEST = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.\w+$|_test\.go$/i;
const SKIP = /^\+.*(\.skip\(|\.only\(|->skip\(|markTestSkipped|@ts-ignore|eslint-disable|phpstan-ignore|t\.Skip\(|#\[ignore)/m;

export async function weakensChecks(repo: string, from: string, to: string, verify: string): Promise<boolean> {
  const changes = (await git(repo, "diff", "--name-status", "--no-renames", `${from}...${to}`)).split("\n").filter(Boolean)
    .map(l => { const [status = "", file = ""] = l.split("\t"); return { status, file }; });
  const guide = verify.includes("/") ? verify.slice(0, verify.lastIndexOf("/") + 1) : verify;
  return changes.some(c => GUARDS.test(c.file) || c.file.startsWith(guide) || (c.status === "D" && TEST.test(c.file)))
    || SKIP.test(await git(repo, "diff", `${from}...${to}`));
}
