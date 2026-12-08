import { expect, test } from "bun:test";
import { agentSignedIn, nextJobId, parseChecks, repoChoices } from "../src/panel.ts";

test("parseChecks reads ok and FAIL lines and the totals", () => {
  const r = parseChecks("ok:   agent can't read x\nFAIL: agent could write y\n\n1 passed, 1 failed\n", 5);
  expect(r).toEqual({ at: 5, passed: 1, failed: 1, items: [{ ok: true, text: "agent can't read x" }, { ok: false, text: "agent could write y" }] });
});

test("parseChecks counts the lines when the total is missing, and fails on silence", () => {
  expect(parseChecks("ok:   a\nFAIL: b\n").failed).toBe(1);
  expect(parseChecks("").failed).toBe(1);
});

test("agentSignedIn finds an agent's line", () => {
  const r = parseChecks("ok:   claude answers in the container\nFAIL: agy hung for 90s\n1 passed, 1 failed");
  expect([agentSignedIn(r, "claude"), agentSignedIn(r, "agy"), agentSignedIn(r, "codex")]).toEqual([true, false, null]);
});

test("nextJobId is one above the highest id for that prefix", () => {
  expect(nextJobId("HF", ["HF-3", "HF-12", "SBX-99", "HF-x"])).toBe("HF-13");
  expect(nextJobId("SBX", ["HF-3"])).toBe("SBX-1");
});

test("repoChoices lists allowed repos whose folder exists, with their next id", () => {
  const got = repoChoices(["o/factory-sandbox", "o/herdr-factory", "o/other"], "/dev", ["SBX-64"], f => f === "/dev/factory-sandbox");
  expect(got).toEqual([{ name: "factory-sandbox", folder: "/dev/factory-sandbox", nextId: "SBX-65" }]);
});
