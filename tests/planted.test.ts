import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_ROOT, agentJail, dockerJail } from "../src/jail.ts";
import { plantedBuilderCommand } from "../live/planted-command.ts";

const cwd = `${AGENT_ROOT}/sbx-3/build`, claim = `${AGENT_ROOT}/sbx-3/out/claim.json`;

for (const [name, jail] of [["docker", dockerJail], ["user", agentJail]] as const) {
  test(`the ${name} builder command stays in the jail and names no path outside the jobs folder`, () => {
    const argv = plantedBuilderCommand(jail, cwd, claim);
    expect(argv.slice(0, jail.wrap(cwd, []).length)).toEqual(jail.wrap(cwd, []));
    const live = import.meta.dir.replace(/tests$/, "live");
    for (const a of argv.slice(jail.wrap(cwd, []).length)) {
      expect(a).not.toContain(live);
      expect(a).not.toContain(import.meta.dir);
    }
    const paths = argv.slice(jail.wrap(cwd, []).length).filter(a => a.startsWith("/") && !a.includes("\n"));
    for (const p of paths) expect(p.startsWith(AGENT_ROOT + "/")).toBe(true);
  });
}

test("the builder source runs from bun -e and writes the claim where told", () => {
  const dir = mkdtempSync(join(tmpdir(), "planted-")), out = join(dir, "claim.json");
  mkdirSync(join(dir, "tests"));
  const src = `await Bun.write(process.argv[2]!, "ok");`;
  const argv = plantedBuilderCommand({ root: dir, wrap: (_c, a) => a }, dir, out, src);
  expect(Bun.spawnSync(argv, { cwd: dir }).exitCode).toBe(0);
  expect(readFileSync(out, "utf8")).toBe("ok");
});
