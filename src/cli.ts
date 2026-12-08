import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { type AgentName, assertAllowed, command, DEFAULT_BUILDER, parseAgent, parseManager, READY, UNATTENDED, verifierFor, VERIFIERS } from "./agents.ts";
import { DOCKER_RUN, dockerJail } from "./jail.ts";
import { loadConfig } from "./config.ts";
import { GitHub } from "./github.ts";
import { Herdr } from "./herdr.ts";
import { agentSignedIn, type CheckRun, parseChecks, repoChoices } from "./panel.ts";
import { Factory } from "./pipeline.ts";
import { must, sh } from "./sh.ts";
import { Store } from "./store.ts";
import type { Issue, Job } from "./types.ts";

const home = process.env.FACTORY_HOME ?? join(homedir(), ".local/state/herdr-factory");
mkdirSync(home, { recursive: true });
const stop = join(home, "STOP");
const [cmd, ...args] = process.argv.slice(2);

// Unattended agents run only in the Docker jail.
const jail = dockerJail;
const open = () => {
  if (!existsSync(DOCKER_RUN)) throw new Error("docker/run.sh is missing");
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
  case "health": { // the Herdr panel's health strip
    const [info, image] = await Promise.all([sh(["docker", "info"], undefined, 5000).catch(() => null), sh(["docker", "image", "inspect", "herdr-factory-agent", "--format", "{{.Created}}"], undefined, 5000).catch(() => null)]);
    const saved = (k: "isolation" | "agents") => { try { return (JSON.parse(readFileSync(join(home, "health.json"), "utf8")) as Record<string, CheckRun>)[k] ?? null; } catch { return null; } };
    const agents = saved("agents"), isolation = saved("isolation"), created = image?.code === 0 ? Date.parse(image.out) : NaN;
    console.log(JSON.stringify({
      docker: info?.code === 0,
      image: { built: image?.code === 0, at: Number.isNaN(created) ? null : created },
      agents: READY.map(name => ({ name, ok: agents ? agentSignedIn(agents, name) : null })), agentsAt: agents?.at ?? null,
      isolation: isolation ? { passed: isolation.passed, total: isolation.passed + isolation.failed, at: isolation.at } : null }));
    break;
  }
  case "check": {
    const root = join(import.meta.dir, "..");
    const run = async (script: string) => { const r = await sh(["bash", join(root, "docker", script)], root, 15 * 60_000); return parseChecks(`${r.out}\n${r.code !== 0 && !r.out ? `FAIL: ${script} ${r.err.slice(-200)}` : ""}`); };
    const isolation = await run("check-isolation.sh"), agents = await run("check-agents.sh");
    writeFileSync(join(home, "health.json"), JSON.stringify({ isolation, agents }));
    for (const [name, r] of [["isolation", isolation], ["agents", agents]] as const) {
      console.log(`${name}: ${r.passed} passed, ${r.failed} failed`);
      for (const i of r.items.filter(i => !i.ok)) console.log(`  FAIL: ${i.text}`);
    }
    process.exit(isolation.failed + agents.failed === 0 ? 0 : 1);
  }
  case "repos": { // the Herdr panel's New job form
    const ids = new Store(join(home, "factory.db")).all().map(j => j.issue.id);
    const repos = repoChoices(UNATTENDED, join(homedir(), "Documents/dev"), ids);
    console.log(args[0] === "--json" ? JSON.stringify({ repos, ready: READY }) : repos.map(r => `${r.name}  ${r.folder}  next ${r.nextId}`).join("\n"));
    break;
  }
  case "stop": await Bun.write(stop, String(Date.now())); console.log("Stopped. Nothing will merge."); break;
  case "resume": rmSync(stop, { force: true }); console.log("Resumed."); break;
  default: console.log("factory run <issue.json> <repo> <base> | retry <id> | continue <id> | launch <id> | doctor <repo> <base> | status | health --json | check | repos --json | stop | resume"); process.exit(cmd ? 1 : 0);
}
