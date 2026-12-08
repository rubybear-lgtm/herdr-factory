import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = realpathSync(mkdtempSync(join(tmpdir(), "runsh-")));
const jobs = join(root, "jobs");
mkdirSync(join(jobs, "a/try-1/build"), { recursive: true });
mkdirSync(join(jobs, "b"), { recursive: true });
const fake = join(root, "docker");
writeFileSync(fake, '#!/bin/sh\nprintf "%s\\n" "$@"\n');
chmodSync(fake, 0o755);

const run = async (dir: string) => {
  const p = Bun.spawn(["docker/run.sh", dir, "true"], { env: { ...process.env, FACTORY_JOBS: jobs, DOCKER: fake }, stdout: "pipe", stderr: "pipe" });
  const code = await p.exited;
  return { code, args: (await new Response(p.stdout).text()).split("\n") };
};

test("mounts only the job's own top folder, working in the requested folder", async () => {
  const { code, args } = await run(join(jobs, "a/try-1/build"));
  expect(code).toBe(0);
  expect(args).toContain(`${jobs}/a:${jobs}/a`);
  expect(args).not.toContain(`${jobs}:${jobs}`);
  expect(args[args.indexOf("-w") + 1]).toBe(`${jobs}/a/try-1/build`);
  expect(args).toContain("--cap-drop");
});
test("a job's top folder mounts as itself", async () => {
  expect((await run(join(jobs, "b"))).args).toContain(`${jobs}/b:${jobs}/b`);
});
test("the jobs folder itself and outside folders are refused", async () => {
  for (const d of [jobs, `${jobs}/`, root, "/tmp", join(jobs, "a/../..")]) expect((await run(d)).code).toBe(2);
});

test("drop removes a job's top folder, which run.sh can't be pointed above", async () => {
  const { drop } = await import("../src/jail.ts");
  const j = join(jobs, "gone");
  mkdirSync(join(j, "try-1/.hidden"), { recursive: true });
  writeFileSync(join(j, "try-1/.hidden/f"), "x");
  const seen: string[] = [];
  const jail = { root: jobs, wrap: (cwd: string, argv: string[]) => { seen.push(cwd); return argv; } };
  await drop(jail, j);
  expect(existsSync(j)).toBe(false);
  expect(seen).toEqual([j]);
});
