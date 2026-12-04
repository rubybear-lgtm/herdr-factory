import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import type { Claim, Plan } from "./types.ts";

const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(text);

function read(path: string): Record<string, unknown> {
  if (!existsSync(path)) throw new Error("the result file is missing");
  let v: unknown;
  try { v = JSON.parse(readFileSync(path, "utf8")); } catch { throw new Error("the result file is not valid JSON"); }
  if (!obj(v)) throw new Error("the result file is not an object");
  return v;
}

export function readClaim(path: string): Claim {
  const c = read(path);
  if (c.kind !== "bug" && c.kind !== "feature" && c.kind !== "chore") throw new Error("claim: bad kind");
  if (!text(c.summary) || !texts(c.requirements) || c.requirements.length === 0) throw new Error("claim: summary and requirements are needed");
  if (!texts(c.testFiles)) throw new Error("claim: testFiles must be a list");
  if (c.testFiles.some(f => f.startsWith("/") || f.startsWith("-") || f.split("/").includes(".."))) throw new Error("claim: testFiles must stay in the project");
  if (c.kind !== "chore" && (!text(c.testCommand) || c.testFiles.length === 0)) throw new Error(`claim: a ${c.kind} needs a test`);
  return { kind: c.kind, summary: c.summary, requirements: c.requirements, testFiles: c.testFiles, testCommand: text(c.testCommand) ? c.testCommand : null };
}

// Every problem returns a reason. Only null means the proof holds.
export function judge(path: string, sha: string, evidenceDir: string, needed: string[]): string | null {
  let v: Record<string, unknown>;
  try { v = read(path); } catch (e) { return `verifier: ${(e as Error).message}`; }
  if (v.sha !== sha) return "verifier: the verdict is for a different commit";
  if (v.result !== "pass") return `verifier: ${text(v.report) ? v.report : "did not pass"}`;
  if (!Array.isArray(v.requirements)) return "verifier: no requirements were tested";
  const seen = new Set<string>();
  for (const r of v.requirements as unknown[]) {
    if (!obj(r) || !text(r.requirement) || !text(r.action) || !texts(r.evidence) || r.evidence.length === 0) return "verifier: a requirement has no action or evidence";
    if (r.result !== "pass") return `verifier: failed requirement: ${r.requirement}`;
    for (const file of r.evidence) {
      const full = resolve(evidenceDir, file);
      if (!full.startsWith(resolve(evidenceDir) + sep) || !existsSync(full) || !statSync(full).isFile() || statSync(full).size === 0) return `verifier: evidence is missing: ${file}`;
    }
    seen.add(r.requirement);
  }
  const missed = needed.find(n => !seen.has(n));
  return missed ? `verifier: requirement was not tested: ${missed}` : null;
}

export function followUps(path: string): string[] {
  try { const v = read(path).followUps; return Array.isArray(v) ? v.filter(text) : []; } catch { return []; }
}

export function readPlan(path: string): Plan {
  const p = read(path);
  if (!text(p.goal) || !texts(p.steps) || p.steps.length === 0) throw new Error("plan: goal and steps are needed");
  if (!texts(p.acceptance) || p.acceptance.length === 0 || p.acceptance.length > 8) throw new Error("plan: 1 to 8 acceptance lines are needed");
  return { goal: p.goal, steps: p.steps, acceptance: p.acceptance, builder: text(p.builder) ? p.builder : null };
}

export function readGuidance(path: string): string {
  const g = read(path);
  if (!text(g.cause) || !text(g.instructions)) throw new Error("guidance: cause and instructions are needed");
  return `Cause: ${g.cause}\nWhat to do: ${g.instructions}`.slice(0, 6000);
}
