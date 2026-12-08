import { expect, test } from "bun:test";
import { LOCAL_ROOT } from "../src/jail.ts";
import { AGENTS, READY, command, parseAgent, verifierFor } from "../src/agents.ts";

const task = (role: "builder" | "verifier", agent: string) => ({ name: "x", role, out: "/out", agent, repo: "/r", cwd: "/w", prompt: "write /elsewhere/claim.json" });
for (const a of READY) test(`${a} builds and someone else checks`, () => {
  expect(command(task("builder", a), LOCAL_ROOT("/"))[0]).toBe(a);
  expect(command(task("verifier", a), LOCAL_ROOT("/"))[0]).toBe(verifierFor(a));
  expect(verifierFor(a)).not.toBe(a);
});
test("agents not signed in are refused", () => {
  for (const a of AGENTS.filter(a => !READY.includes(a))) expect(() => parseAgent(a)).toThrow(/not signed in/);
});
test("unknown agents are refused", () => { expect(() => parseAgent("bash")).toThrow(/unknown agent/); });
test("a validator can be chosen, but not the builder itself", () => {
  expect(verifierFor("codex", "agy")).toBe("agy");
  expect(() => verifierFor("agy", "agy")).toThrow(/own work/);
  expect(() => verifierFor("claude", "omp")).toThrow(/must be/);
});
test("issue text can't change the output folder", () => {
  for (const a of READY) expect(command(task("builder", a)).slice(0, -1)).not.toContain("/elsewhere");
});
import { jrun, LOCAL_ROOT as L } from "../src/jail.ts";
test("nothing runs outside the agent folder", async () => {
  await expect(jrun(L("/tmp/agent-root"), "/tmp/elsewhere", ["true"])).rejects.toThrow(/outside the agent folder/);
  await expect(jrun(L("/tmp/agent-root"), "/tmp/agent-root-2", ["true"])).rejects.toThrow(/outside the agent folder/);
});
import { dockerJail, DOCKER_RUN } from "../src/jail.ts";
test("agents start in the container by default, in their folder", () => {
  const argv = command(task("builder", "claude"));
  expect(argv.slice(0, 2)).toEqual([DOCKER_RUN, "/w"]);
  expect(argv).toEqual(command(task("builder", "claude"), dockerJail));
  expect(argv).toContain("/opt/pstack");
  expect(argv.slice(2, 5)).toEqual(["sh", "-c", 'bun -e "$0" && exec "$@"']);
});
test("the Mac user fallback is gone", async () => {
  const jail = await import("../src/jail.ts") as Record<string, unknown>;
  for (const k of ["agentJail", "chooseJail", "AGENT_USER", "FACTORY_RUN"]) expect(jail[k]).toBeUndefined();
});
