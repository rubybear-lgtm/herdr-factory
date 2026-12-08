import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { type AgentName, assertAllowed, command, DEFAULT_BUILDER, parseAgent, parseManager, verifierFor, VERIFIERS } from "./agents.ts";
import { agentJail, chooseJail, DOCKER_RUN, FACTORY_RUN } from "./jail.ts";
import { loadConfig } from "./config.ts";
import { GitHub } from "./github.ts";
import { Herdr } from "./herdr.ts";
import { Factory } from "./pipeline.ts";
import { must, sh } from "./sh.ts";
import { Store } from "./store.ts";
import type { Issue, Job } from "./types.ts";

const home = process.env.FACTORY_HOME ?? join(homedir(), ".local/state/herdr-factory");
mkdirSync(home, { recursive: true });
const stop = join(home, "STOP");
const [cmd, ...args] = process.argv.slice(2);

// Unattended agents run only in the jail: a Docker container (default) or the factory-agent Mac user.
const jail = chooseJail();
const open = () => {
  if (jail === agentJail && !existsSync(FACTORY_RUN)) throw new Error("the agent user is not set up. Run: sudo bash setup/install.sh");
  if (jail !== agentJail && !existsSync(DOCKER_RUN)) throw new Error("docker/run.sh is missing");
  const store = new Store(join(home, "factory.db"));
  return { store, factory: new Factory({ store, home, jail, agents: new Herdr(t => command(t, jail)), forge: new GitHub(), stopped: () => existsSync(stop), pollMs: 5000, graceMs: 60_000,
    notify: (title, body) => { console.log(`! ${title}: ${body}`); } }) };
};
const go = async (id: string, f: Factory, store: Store) => {
  const j = await f.run(id);
  for (const h of store.history(id)) console.log(new Date(h.at).toISOString(), h.stage, "|", h.note.slice(0, 600));
  console.log(`${id}: ${j.stage} ${j.sha ?? ""}`);
};

// A Herdr name is unique while live, so a job can't have two launched runners.
const launch = async (job: Job) => {
  await assertAllowed(job.repo);
  if (job.stage === "done" || job.stage === "merged_outside") throw new Error("this job is finished");
  await must(["herdr-core", "run", "--bg", "--rm", "--json", "--no-parent", "--no-notify", "--name", `run-${job.issue.id.toLowerCase()}`,
    "--cwd", join(import.meta.dir, ".."), "--", process.execPath, import.meta.path, job.stage === "needs_human" ? "retry" : "continue", job.issue.id]);
  console.log("started");
};

switch (cmd) {
  case "run": {
    const [file, repo, base] = args;
    if (!file || !repo || !base) throw new Error("usage: factory run <issue.json> <repo> <base>");
    await assertAllowed(resolve(repo));
    const { store, factory } = open();
    const job = factory.create(await Bun.file(file).json() as Issue, resolve(repo), base);
    await assertAllowed(job.repo);
    await go(job.issue.id, factory, store);
    break;
  }
  case "retry": {
    const { store, factory } = open();
    const job = store.get(args[0] ?? "");
    if (!job) throw new Error("no such job");
    await assertAllowed(job.repo);
    await factory.retry(job.issue.id);
    await go(job.issue.id, factory, store);
    break;
  }
  case "doctor": {
    const [repo, base] = args;
    if (!repo || !base) throw new Error("usage: factory doctor <repo> <base>");
    let ok = true;
    const say = (good: boolean, text: string) => { ok &&= good; console.log(`${good ? "ok  " : "FAIL"} ${text}`); };
    for (const bin of ["git", "gh", "herdr-core"]) say(Bun.which(bin) !== null, `${bin} is installed`);
    say((await sh(["gh", "auth", "status"])).code === 0, "GitHub login works");
    try {
      const c = await loadConfig(resolve(repo), base);
      say(true, `factory.toml on ${base} is valid (${c.checks.length} checks, ci ${c.ci})`);
    } catch (e) { say(false, (e as Error).message); }
    process.exit(ok ? 0 : 1);
  }
  case "continue": {
    const { store, factory } = open();
    const job = store.get(args[0] ?? "");
    if (!job) throw new Error("no such job");
    await assertAllowed(job.repo);
    await go(job.issue.id, factory, store);
    break;
  }
  case "submit": { // used by the Linear menu
    const [raw, repo, base, name, checker, boss] = args;
    if (!raw || !repo || !base || !name) throw new Error("usage: factory submit <issue json> <repo> <base> <agent|auto> [validator] [manager|none]");
    const i = JSON.parse(raw) as Issue;
    if ([i.id, i.title, i.body].some(x => typeof x !== "string")) throw new Error("the issue needs an id, title and body");
    const manager = boss && boss !== "none" ? parseManager(boss) : undefined;
    if (name === "auto" && (!manager || !VERIFIERS.some(v => v === checker))) throw new Error("auto needs a manager and a validator");
    const builder = name === "auto" ? "auto" : parseAgent(name), verifier = builder === "auto" ? checker! : verifierFor(builder, checker);
    if (existsSync(stop)) throw new Error("the factory is stopped");
    await assertAllowed(resolve(repo));
    await loadConfig(resolve(repo), base);
    if (jail === agentJail) for (const a of [builder, verifier, manager]) if (a && a !== "auto" && !Bun.which(a)) throw new Error(`${a} is not installed`);
    const { store, factory } = open();
    if (store.get(i.id)) throw new Error(`${i.id} is already in the factory. Open the Factory panel.`);
    await launch(factory.create(i, resolve(repo), base, builder, verifier, manager));
    break;
  }
  case "launch": {
    const job = new Store(join(home, "factory.db")).get(args[0] ?? "");
    if (!job) throw new Error("no such job");
    if (existsSync(stop)) throw new Error("the factory is stopped");
    await launch(job);
    break;
  }
  case "status": {
    const store = new Store(join(home, "factory.db"));
    if (args[0] === "--json") {
      const raw = JSON.parse(await must(["herdr-core", "ls", "--json"]));
      const live = (Array.isArray(raw) ? raw : raw.terminals) as { name?: string; address: string }[];
      const jobs = await Promise.all(store.all().map(async j => {
        const key = j.issue.id.toLowerCase();
        const url = (await sh(["git", "remote", "get-url", "origin"], j.repo)).out.replace(/^git@github\.com:/, "https://github.com/").replace(/\.git$/, "");
        return { id: j.issue.id, title: j.issue.title, stage: j.stage, attempt: j.attempt, reason: j.reason, builder: j.builder === "auto" ? "manager picks, then" : j.builder ?? DEFAULT_BUILDER, manager: j.manager ?? null, verifier: j.verifier ?? verifierFor((j.builder ?? DEFAULT_BUILDER) as AgentName), pr: j.pr,
          url: j.pr && url.startsWith("https://github.com/") ? `${url}/pull/${j.pr}` : null,
          agent: live.find(t => t.name?.startsWith(`f-${key}-`))?.address ?? null,
          running: live.some(t => t.name === `run-${key}`),
          history: store.history(j.issue.id).slice(-12) };
      }));
      console.log(JSON.stringify({ stopped: existsSync(stop), jobs: jobs.reverse() }));
      break;
    }
    if (existsSync(stop)) console.log("STOPPED");
    for (const j of store.all()) console.log(`${j.issue.id}  ${j.stage}  try ${j.attempt}  ${j.pr ? `PR #${j.pr}` : ""}  ${j.reason ?? ""}`);
    break;
  }
  case "stop": await Bun.write(stop, String(Date.now())); console.log("Stopped. Nothing will merge."); break;
  case "resume": rmSync(stop, { force: true }); console.log("Resumed."); break;
  default: console.log("factory run <issue.json> <repo> <base> | retry <id> | continue <id> | launch <id> | doctor <repo> <base> | status | stop | resume"); process.exit(cmd ? 1 : 0);
}
