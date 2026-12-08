import { homedir } from "node:os";
import { join } from "node:path";
import { agentJail, type Jail } from "./jail.ts";
import { must } from "./sh.ts";
import type { AgentTask } from "./types.ts";

// Ruben allowed unattended agents here only. Adding a repo needs a new OK.
const UNATTENDED = new Set(["rubybear-lgtm/factory-sandbox"]);

export async function assertAllowed(repo: string) {
  for (const flag of [[], ["--push"]]) {
    const url = await must(["git", "remote", "get-url", ...flag, "origin"], repo);
    const name = /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url)?.[1];
    if (!name || !UNATTENDED.has(name)) throw new Error(`unattended agents are not allowed in ${url}`);
  }
}

export const AGENTS = ["claude", "codex", "agy", "omp"] as const;
export type AgentName = typeof AGENTS[number];
export const DEFAULT_BUILDER: AgentName = "claude";

// Agents signed in as factory-agent. Sign one in before adding it here.
export const READY: readonly AgentName[] = ["claude", "agy"];

export function parseAgent(name: string): AgentName {
  const found = AGENTS.find(a => a === name);
  if (!found) throw new Error(`unknown agent ${name}. Choose ${READY.join(", ")}`);
  if (!READY.includes(found)) throw new Error(`${found} is not signed in as factory-agent. Choose ${READY.join(", ")}`);
  return found;
}

export const VERIFIERS = ["claude", "agy"] as const;

// The checker must not be the agent that wrote the code.
export function verifierFor(builder: AgentName, wanted?: string): AgentName {
  if (wanted === undefined) return builder === "claude" ? "agy" : "claude";
  const found = VERIFIERS.find(v => v === wanted);
  if (!found) throw new Error(`the validator must be ${VERIFIERS.join(" or ")}`);
  if (found === builder) throw new Error(`${builder} can't check its own work`);
  return found;
}

export const MANAGERS = ["claude", "agy"] as const;
export function parseManager(name: string): string {
  if (!MANAGERS.some(m => m === name)) throw new Error(`the manager must be ${MANAGERS.join(" or ")}`);
  return name;
}

// The builders a manager may pick from.
export const choices = (verifier?: string): AgentName[] => READY.filter(a => a !== verifier);

// Where pstack lives for the agent user, who can't read Ruben's home folder.
export const AGENT_PSTACK = "/usr/local/lib/factory-agent/pstack";

// Claude asks to trust each new git folder, and every try is a new one. Trust it first, then start Claude.
const TRUST = `const f=require("fs"),p=process.env.HOME+"/.claude.json",t=p+"."+process.pid;
const c=f.existsSync(p)?JSON.parse(f.readFileSync(p,"utf8")):{};c.projects??={};
c.projects[process.cwd()]={...c.projects[process.cwd()],hasTrustDialogAccepted:true};
f.writeFileSync(t,JSON.stringify(c,null,2));f.renameSync(t,p);`;
const trusted = (argv: string[]) => ["sh", "-c", 'bun -e "$0" && exec "$@"', TRUST, ...argv];

export function command(task: AgentTask, jail: Jail = agentJail): string[] {
  const argv = agentArgv(task, jail === agentJail ? AGENT_PSTACK : join(homedir(), "Documents/dev/artfct-pstack"));
  return jail.wrap(task.cwd, jail === agentJail && argv[0] === "claude" ? trusted(argv) : argv);
}

function agentArgv(task: AgentTask, pstack: string): string[] {
  const out = task.out;
  const agent = task.role === "manager" ? parseAgent(parseManager(task.agent ?? ""))
    : task.role === "builder" ? parseAgent(task.agent ?? DEFAULT_BUILDER)
    : verifierFor(parseAgent(task.agent ?? DEFAULT_BUILDER), task.verifier);
  switch (agent) {
    case "claude": return ["claude", "--permission-mode", "bypassPermissions", "--strict-mcp-config",
      "--plugin-dir", pstack,
      "--disallowedTools", "Bash(git push:*),Bash(gh:*),Agent,WebFetch,WebSearch", "--", task.prompt];
    // Codex may not write to .git, so the factory commits for it.
    case "codex": return ["codex", "-a", "never", "-s", "workspace-write", "--add-dir", out, "--", task.prompt];
    case "agy": return ["agy", "--dangerously-skip-permissions", "--settings", JSON.stringify({ trustedWorkspaces: [task.cwd] }), "--add-dir", out, "--prompt-interactive", task.prompt];
    case "omp": return ["omp", "--approval-mode", "yolo", "--no-tools", "--tools", "read,bash,edit,write,grep,glob", "--add-dir", out, task.prompt];
  }
}
