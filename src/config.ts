import { must, sh } from "./sh.ts";
import type { Config } from "./types.ts";

export function parseConfig(text: string): Config {
  const c = Bun.TOML.parse(text) as Record<string, unknown>;
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string" && x.length > 0);
  const fail = (m: string): never => { throw new Error(`factory.toml: ${m}`); };
  if (typeof c.base !== "string" || !c.base) fail("base is missing");
  if (!strings(c.checks) || c.checks.length === 0) fail("checks needs at least one command");
  if (c.ci !== "required" && c.ci !== "none") fail('ci must be "required" or "none"');
  if (typeof c.verify !== "string" || !c.verify) fail("verify guide is missing");
  if (c.driver !== "web" && c.driver !== "cli" && c.driver !== "api") fail('driver must be "web", "cli" or "api"');
  if (c.setup !== undefined && !strings(c.setup)) fail("setup must be a list of commands");
  const minutes = c.stage_minutes ?? 60;
  if (typeof minutes !== "number" || minutes <= 0) fail("stage_minutes must be above 0");
  return { base: c.base as string, checks: c.checks as string[], ci: c.ci as Config["ci"], verify: c.verify as string,
    driver: c.driver as Config["driver"], setup: (c.setup ?? []) as string[], stageMinutes: minutes as number };
}

// Always read from the base branch, so a pull request can't change its own rules.
export async function loadConfig(repo: string, base: string): Promise<Config> {
  await must(["git", "fetch", "-q", "origin", base], repo);
  const config = parseConfig(await must(["git", "show", `origin/${base}:factory.toml`], repo));
  if (config.base !== base) throw new Error(`factory.toml: base is ${config.base}, expected ${base}`);
  if ((await sh(["git", "cat-file", "-e", `origin/${base}:${config.verify}`], repo)).code !== 0)
    throw new Error(`factory.toml: verify guide ${config.verify} is not on ${base}`);
  return config;
}
