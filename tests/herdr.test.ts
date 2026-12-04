import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { Herdr } from "../src/herdr.ts";
import type { AgentTask } from "../src/types.ts";

// Real hc, fake agent: reports status the way real agents do and stays alive after finishing.
const live = process.env.FACTORY_LIVE ? test : test.skip;
const say = (s: string) => `printf '\\033]7501;state=${s}\\033\\\\'`;
const name = (s: string) => `f-test-${process.pid}-${s}`;

for (const [end, kind] of [["done", "settled"], ["blocked", "blocked"], ["error", "dead"]] as const)
  live(`agent that reports ${end}`, async () => {
    const h = new Herdr(() => ["/bin/sh", "-c", `${say("working")}; sleep 3; ${say(end)}; sleep 60`]);
    const t: AgentTask = { name: name(end), role: "builder", out: tmpdir(), repo: tmpdir(), cwd: tmpdir(), prompt: "" };
    try {
      await h.ensure(t); await h.ensure(t);
      expect((await h.wait(t.name, 1000)).kind).toBe("running");
      expect((await h.wait(t.name, 10_000)).kind).toBe(kind);
    } finally { await h.close(t.name); }
    expect((await h.wait(t.name, 1000)).kind).toBe("dead");
  }, 30_000);

live("startup idle is not finished", async () => {
  const h = new Herdr(() => ["/bin/sh", "-c", `${say("idle")}; sleep 6; ${say("working")}; sleep 2; ${say("done")}; sleep 60`]);
  const t: AgentTask = { name: name("idle"), role: "builder", out: tmpdir(), repo: tmpdir(), cwd: tmpdir(), prompt: "" };
  try {
    await h.ensure(t); await Bun.sleep(1000);
    expect((await h.wait(t.name, 1000)).kind).toBe("running");
    await Bun.sleep(8000);
    expect((await h.wait(t.name, 5000)).kind).toBe("settled");
  } finally { await h.close(t.name); }
}, 30_000);
