import { expect, test } from "bun:test";
import { AGENTS, command, parseAgent, verifierFor } from "../src/agents.ts";

const task = (role: "builder" | "verifier", agent: string) => ({ name: "x", role, out: "/out", agent, repo: "/r", cwd: "/w", prompt: "write /elsewhere/claim.json" });
for (const a of AGENTS) test(`${a} builds and someone else checks`, () => {
  expect(command(task("builder", a))[0]).toBe(a);
  expect(command(task("verifier", a))[0]).toBe(verifierFor(a));
  expect(verifierFor(a)).not.toBe(a);
});
test("unknown agents are refused", () => { expect(() => parseAgent("bash")).toThrow(/unknown agent/); });
test("a validator can be chosen, but not the builder itself", () => {
  expect(verifierFor("codex", "agy")).toBe("agy");
  expect(() => verifierFor("agy", "agy")).toThrow(/own work/);
  expect(() => verifierFor("claude", "omp")).toThrow(/must be/);
});
test("issue text can't change the output folder", () => {
  for (const a of AGENTS) expect(command(task("builder", a)).slice(0, -1)).not.toContain("/elsewhere");
});
