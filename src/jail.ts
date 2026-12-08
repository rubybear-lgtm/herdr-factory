import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { must, sh, type Result } from "./sh.ts";

// Git run as Ruben never runs repo hooks: agents wrote that code.
export const SAFE_GIT = ["git", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];
export const rgit = (cwd: string, ...args: string[]) => must([...SAFE_GIT, ...args], cwd);

// Everything that touches agent-written files goes through a Jail.
export interface Jail {
  root: string;                                   // all agent files live under here
  wrap(cwd: string, argv: string[]): string[];   // the argv that runs argv in cwd as the agent user
  pstack?: string;                                // where agents find pstack, if not in Ruben's folder
  trustClaude?: boolean;                          // mark each job folder trusted before Claude starts
}

export const LOCAL_ROOT = (root: string): Jail => ({ root, wrap: (_cwd, argv) => argv });

export const AGENT_USER = "factory-agent";
export const FACTORY_RUN = "/usr/local/libexec/factory-run";
export const AGENT_ROOT = "/Users/Shared/factory/jobs";
export const agentJail: Jail = { root: AGENT_ROOT, pstack: "/usr/local/lib/factory-agent/pstack", trustClaude: true,
  wrap: (cwd, argv) => ["sudo", "-n", "-u", AGENT_USER, FACTORY_RUN, cwd, ...argv] };

// The default: agents run in a Linux container that sees only the jobs folder and its own home volume.
// No macOS keychain or screen exists in there, so no sign-in box can stall a job.
export const DOCKER_RUN = resolve(import.meta.dir, "../docker/run.sh");
export const dockerJail: Jail = { root: AGENT_ROOT, pstack: "/opt/pstack", trustClaude: true,
  wrap: (cwd, argv) => [DOCKER_RUN, cwd, ...argv] };

// FACTORY_JAIL=user picks the factory-agent Mac user instead.
export const chooseJail = (name = process.env.FACTORY_JAIL ?? "docker"): Jail => {
  if (name === "docker") return dockerJail;
  if (name === "user") return agentJail;
  throw new Error(`FACTORY_JAIL must be docker or user, not ${name}`);
};

function inside(jail: Jail, path: string) {
  const full = resolve(path);
  if (full !== resolve(jail.root) && !full.startsWith(resolve(jail.root) + sep)) throw new Error(`${path} is outside the agent folder`);
  return full;
}

export const jrun = async (jail: Jail, cwd: string, argv: string[], timeout?: number): Promise<Result> => sh(jail.wrap(inside(jail, cwd), argv), inside(jail, cwd), timeout);
export async function jmust(jail: Jail, cwd: string, argv: string[], timeout?: number) {
  const r = await jrun(jail, cwd, argv, timeout);
  if (r.code !== 0) throw new Error(`${argv.join(" ")} failed (${r.code}): ${r.err || r.out}`);
  return r.out;
}
const jgit = (jail: Jail, cwd: string, ...args: string[]) => jmust(jail, cwd, ["git", "-c", "core.fsmonitor=false", ...args]);

// A folder agents can write in. Made as Ruben, in the shared folder.
export function shareDir(jail: Jail, path: string) {
  // The jobs folder passes its access rules on to new folders. Ruben's own folders stay private.
  mkdirSync(inside(jail, path), { recursive: true });
  return path;
}

// A fresh copy of the code at sha, made by the agent user from a bundle.
// The copy names the base as origin/<base>, so agents can diff against it.
export async function prepare(jail: Jail, repo: string, path: string, sha: string, base: string, baseSha: string, branch?: string) {
  inside(jail, path);
  if (existsSync(path)) return;
  const tag = `${process.pid}-${Date.now()}`, work = `refs/factory/tmp/${tag}`, bundle = `${path}.bundle`;
  shareDir(jail, dirname(path));
  await rgit(repo, "update-ref", work, sha);
  await rgit(repo, "update-ref", `refs/factory/base/${tag}`, baseSha);
  try {
    await rgit(repo, "bundle", "create", "-q", bundle, work, `refs/factory/base/${tag}`);
  } finally {
    await rgit(repo, "update-ref", "-d", work);
    await rgit(repo, "update-ref", "-d", `refs/factory/base/${tag}`);
  }
  try {
    await jmust(jail, dirname(path), ["git", "clone", "-q", "--no-checkout", "--config", "core.sharedRepository=group", bundle, path], 600_000);
    await jgit(jail, path, "fetch", "-q", bundle, `refs/factory/base/${tag}:refs/remotes/origin/${base}`);
    await jgit(jail, path, "checkout", "-q", ...(branch ? ["-B", branch] : ["--detach"]), sha);
    await jgit(jail, path, "remote", "remove", "origin").catch(() => {});
    await jgit(jail, path, "update-ref", `refs/remotes/origin/${base}`, baseSha);
  } finally { rmSync(bundle, { force: true }); }
}

export async function drop(jail: Jail, path: string) {
  if (!existsSync(inside(jail, path))) return;
  // A job's top folder can't be removed from inside its own mount: empty it there, then remove the husk here.
  if (resolve(dirname(path)) === resolve(jail.root)) {
    await jmust(jail, path, ["find", ".", "-mindepth", "1", "-delete"]);
    rmSync(path, { recursive: true, force: true });
    return;
  }
  await jmust(jail, dirname(path), ["rm", "-rf", "--", path]);
}

// What the agent left behind. It runs as the agent, so it can only lie about its own work, and the script checks the commit itself.
export async function inspect(jail: Jail, path: string) {
  const [status, branch, head] = await Promise.all([jgit(jail, path, "status", "--porcelain"), jgit(jail, path, "branch", "--show-current"), jgit(jail, path, "rev-parse", "HEAD")]);
  return { dirty: status.length > 0, branch, head };
}

export async function commitAll(jail: Jail, path: string, message: string) {
  await jgit(jail, path, "add", "-A");
  await jgit(jail, path, "commit", "-qm", message);
}

// Copies a commit from the agent's copy into Ruben's repo. Git runs its reading side as the agent.
export async function collect(jail: Jail, repo: string, path: string, sha: string) {
  const upload = jail.wrap(inside(jail, path), ["git-upload-pack"]).map(a => `'${a.replace(/'/g, "'\\''")}'`).join(" ");
  await rgit(repo, "fetch", "-q", "--no-tags", "--upload-pack", upload, path, `+${sha}:refs/factory/collected/${sha}`);
  await rgit(repo, "update-ref", "-d", `refs/factory/collected/${sha}`);
  if (await rgit(repo, "cat-file", "-t", sha) !== "commit") throw new Error(`${sha} is not a commit`);
}

export async function checkout(jail: Jail, path: string, sha: string, files: string[]) {
  await jgit(jail, path, "checkout", "-q", sha, "--", ...files);
}
