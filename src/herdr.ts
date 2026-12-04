import { must, sh } from "./sh.ts";
import type { AgentState, AgentTask, Agents } from "./types.ts";

interface Terminal { address: string; name: string | null; state: string; turn: number; status: { state: string; msg?: string } | null; first_message?: { sent: boolean; reason?: string } | null }
const HC = "herdr-core";

export class Herdr implements Agents {
  // Builds the command for a role. The prompt is always the last argument.
  constructor(private command: (task: AgentTask) => string[], private bin = HC) {}

  private async find(name: string): Promise<Terminal | null> {
    const raw = JSON.parse(await must([this.bin, "ls", "--all", "--json"]));
    const list: Pick<Terminal, "address" | "name" | "state">[] = Array.isArray(raw) ? raw : raw.terminals;
    const all = list.filter(t => t.name === name);
    const found = all.find(t => t.state === "live") ?? all.at(-1);
    // The list is a short form. Only get has the full status.
    return found ? JSON.parse(await must([this.bin, "get", found.address, "--json"])) as Terminal : null;
  }

  async ensure(task: AgentTask) {
    if (await this.find(task.name)) return;
    // Detached: the agent must outlive this script and must not message whoever started it.
    await must([this.bin, "run", "--bg", "--json", "--no-parent", "--no-notify", "--name", task.name,
      "--label", "factory=1", "--cwd", task.cwd, "--", ...this.command(task)]);
  }

  async wait(name: string, ms: number): Promise<AgentState> {
    const t = await this.find(name);
    if (!t) return { kind: "dead", why: "terminal is gone" };
    if (t.state !== "live") return { kind: "dead", why: "agent exited" };
    if (t.first_message?.sent === false) return { kind: "blocked", why: `task was not delivered: ${t.first_message.reason ?? "unknown"}` };
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    const r = await sh([this.bin, "wait", t.address, "--json", "--timeout", String(seconds)], undefined, (seconds + 10) * 1000);
    const now = await this.find(name);
    if (!now || now.state !== "live") return { kind: "dead", why: "agent exited" };
    switch (now.status?.state) {
      case "blocked": return { kind: "blocked", why: now.status.msg ?? "agent is waiting for a person" };
      case "error": return { kind: "dead", why: now.status.msg ?? "agent reported an error" };
      case "done": return { kind: "settled" };
      // Idle before the first turn ends means it is still starting up.
      case "idle": return { kind: now.turn > 0 ? "settled" : "running" };
      default:
        if (r.code !== 0 && r.code !== 124 && !r.out) throw new Error(`hc wait failed: ${r.err}`);
        return { kind: "running" };
    }
  }

  async screen(name: string) { return (await sh([this.bin, "read", name, "--lines", "200"])).out; }

  async close(name: string) {
    const t = await this.find(name);
    if (!t) return;
    if (t.state === "live") await sh([this.bin, "kill", t.address]);
    await sh([this.bin, "rm", t.address]);
  }
}
