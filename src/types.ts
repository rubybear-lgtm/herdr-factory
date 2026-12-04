export type Stage = "planning" | "reviewing" | "building" | "publishing" | "checking" | "verifying" | "merging"
  | "done" | "needs_human" | "merged_outside";

export interface Issue { id: string; title: string; body: string }

export interface Job {
  issue: Issue; builder?: string; verifier?: string; manager?: string; plan?: Plan | null; repo: string; base: string; firstAttempt: number; mergeIntent: string | null; stage: Stage; attempt: number; verifyRound: number; baseMoves: number;
  branch: string; pr: number | null; sha: string | null; baseSha: string | null;
  feedback: string | null; reason: string | null; stageSince: number;
}

export interface Plan { goal: string; steps: string[]; acceptance: string[]; builder: string | null }

export interface Claim {
  kind: "bug" | "feature" | "chore";
  summary: string;
  requirements: string[];
  testFiles: string[];
  testCommand: string | null;
}

export interface Verdict {
  sha: string; result: "pass" | "fail"; report: string;
  requirements: { requirement: string; result: "pass" | "fail"; action: string; evidence: string[] }[];
}

export interface Config {
  base: string; checks: string[]; ci: "required" | "none"; verify: string; driver: "web" | "cli" | "api";
  stageMinutes: number; setup: string[];
}

export type AgentState = { kind: "running" } | { kind: "settled" } | { kind: "blocked"; why: string } | { kind: "dead"; why: string };
export interface AgentTask { name: string; role: "manager" | "builder" | "verifier"; out: string; agent?: string; verifier?: string; repo: string; cwd: string; prompt: string }
export interface Agents {
  ensure(task: AgentTask): Promise<void>;
  wait(name: string, ms: number): Promise<AgentState>;
  close(name: string): Promise<void>;
  screen?(name: string): Promise<string>;
}

export interface Pr { number: number; state: "OPEN" | "MERGED" | "CLOSED"; headSha: string; base: string }
export interface Forge {
  findPr(repo: string, branch: string): Promise<Pr | null>;
  openPr(repo: string, branch: string, base: string, title: string, body: string): Promise<Pr>;
  ci(repo: string, sha: string, pr: number): Promise<"pass" | "fail" | "pending">;
  merge(repo: string, pr: number, sha: string): Promise<void>;
}
