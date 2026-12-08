import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_ROOT, agentJail, dockerJail } from "../src/jail.ts";
import { plantedBuilderCommand } from "../live/planted-command.ts";

const cwd = `${AGENT_ROOT}/sbx-3/build`, claim = `${AGENT_ROOT}/sbx-3/out/claim.json`;

for (const [name, jail] of [["docker", dockerJail], ["user", agentJail]] as const) {
  test(`the ${name} builder command carries its source inline and names no file outside the jobs folder`, () => {
    const argv = plantedBuilderCommand(jail, cwd, claim);
    const prefix = jail.wrap(cwd, []);
    expect(argv.slice(0, prefix.length)).toEqual(prefix);
    const own = argv.slice(prefix.length);
    const [bun, flag, source, ...rest] = own;
    expect([bun, flag]).toEqual(["bun", "-e"]);
    expect(source).toContain(readFileSync(`${import.meta.dir}/../live/planted-builder.ts`, "utf8"));
    expect(rest).toEqual([claim]);
    // A script file such as `bun live/planted-builder.ts` is not in the container's mounts, however it is spelled.
    for (const a of own) if (!a.includes("\n")) expect(a).not.toMatch(/\.ts$/);
    for (const a of own) if (a.startsWith("/") && !a.includes("\n")) expect(a.startsWith(AGENT_ROOT + "/")).toBe(true);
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

test("planted.ts picks its jail with chooseJail and builds the builder command with the jail's wrap", () => {
  const src = readFileSync(`${import.meta.dir}/../live/planted.ts`, "utf8");
  expect(src).toContain("chooseJail()");
  expect(src).not.toContain("agentJail");
  expect(src).toMatch(/plantedBuilderCommand\(jail,/);
  expect(src).toMatch(/command\(task, jail\)/);
  expect(src).toMatch(/jail,\s*agents/);
  // No script path outside the jobs folder in the command it builds.
  expect(src).not.toMatch(/bun[`"',\s]+\$\{import\.meta\.dir\}/);
  expect(src).not.toContain("planted-builder.ts");
});
