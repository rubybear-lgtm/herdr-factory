import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Fake the root-only commands on PATH and log each call, so the script runs without sudo.
const run = async (opts: { sudoUser?: string; jobs: boolean; userExists: boolean }) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "uninstall-")));
  const bin = join(root, "bin");
  const log = join(root, "log");
  const jobs = join(root, "factory/jobs");
  mkdirSync(bin);
  if (opts.jobs) mkdirSync(jobs, { recursive: true });
  writeFileSync(log, "");
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  const logIt = `echo "$(basename $0) $*" >> ${log}`;
  stub("id", `if [ "$1" = -u ]; then echo 0; elif [ ${opts.userExists ? 1 : 0} = 1 ]; then :; else exit 1; fi`);
  for (const c of ["rm", "chown", "chmod", "sysadminctl"]) stub(c, logIt);
  // ls shows one factory-agent ACL entry on the first call for each path, then none.
  stub("ls", `m=${root}/seen$(echo "$@" | tr -c a-z0-9 _); if [ -e $m ]; then echo "drwx------ 2 u g 64 x $2"; else : > $m; echo "drwx------+ 2 u g 64 x $2"; echo " 0: user:factory-agent allow list"; fi`);
  const env: Record<string, string> = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FACTORY_JOBS: jobs } as Record<string, string>;
  delete env.SUDO_USER;
  if (opts.sudoUser) env.SUDO_USER = opts.sudoUser;
  const p = Bun.spawn(["bash", "setup/uninstall.sh"], { env, stdout: "pipe", stderr: "pipe" });
  const code = await p.exited;
  return { code, calls: readFileSync(log, "utf8").split("\n").filter(Boolean), jobs };
};

test("keeps /Users/Shared/factory and the jobs folder, removes the rest", async () => {
  const { code, calls } = await run({ sudoUser: "alice", jobs: true, userExists: true });
  expect(code).toBe(0);
  expect(calls).toContain("rm -rf /usr/local/lib/factory-agent");
  expect(calls).toContain("rm -f /etc/sudoers.d/factory-agent /usr/local/libexec/factory-run");
  expect(calls.filter((c) => c.startsWith("rm") && c.includes("/Users/Shared/factory"))).toEqual([]);
  expect(calls).toContain("sysadminctl -deleteUser factory-agent");
});

test("removes factory-agent ACL entries, then hands the jobs folder to the sudo user at 700", async () => {
  const { calls, jobs } = await run({ sudoUser: "alice", jobs: true, userExists: true });
  expect(calls).toContain(`chmod -h -a# 0 ${jobs}`);
  expect(calls).toContain(`chown -R alice ${jobs}`);
  expect(calls).toContain(`chmod 700 ${jobs}`);
  const at = (s: string) => calls.indexOf(s);
  expect(at(`chmod -h -a# 0 ${jobs}`)).toBeLessThan(at(`chown -R alice ${jobs}`));
  expect(at(`chown -R alice ${jobs}`)).toBeLessThan(at("sysadminctl -deleteUser factory-agent"));
});

test("refuses to run without SUDO_USER", async () => {
  const { code, calls } = await run({ jobs: true, userExists: true });
  expect(code).not.toBe(0);
  expect(calls).toEqual([]);
});

test("works when the user and the jobs folder are already gone", async () => {
  const { code, calls } = await run({ sudoUser: "alice", jobs: false, userExists: false });
  expect(code).toBe(0);
  expect(calls.some((c) => c.startsWith("chown") || c.startsWith("sysadminctl"))).toBe(false);
});
