import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, closeOverlay, exec, home, knownAgents, notify, pickFolder, props, run, setShared, theme } from "herdr";
import { agentFor, call, delegate, folderFor, settings, start } from "./actions.js";

// One issue's menu: start an agent here, or delegate in Linear (asked first).
export default class IssueMenu extends View {
  init(_props, cx) {
    this.known = []; this.names = [];
    if (checking()) return;
    cx.spawn(async cx => {
      try { this.names = (await settings()).delegates ?? []; this.known = (await knownAgents({ on: null })).filter(a => a.installed); }
      catch (e) { this.error = String(e.message ?? e); }
      cx.notify();
    });
  }

  close() { closeOverlay(props().overlay); }

  work(label, cx, fn) {
    if (this.busy) return;
    this.busy = label; this.error = null; cx.notify();
    cx.spawn(async cx => {
      try { if (await fn() !== false) { this.close(); return; } }
      catch (e) { this.error = String(e.message ?? e); }
      this.busy = null; cx.notify();
    });
  }

  startHere(argv, choose, cx) {
    const issue = props().issue;
    this.work("Preparing a worktree…", cx, async () => {
      let place = choose ? null : await folderFor(issue);
      if (!place) {
        const folder = await pickFolder({ prompt: `Project folder for ${issue.identifier}` });
        if (!folder) return false;
        place = { folder };
      }
      await start(issue, place, argv);
    });
  }

  send(name, cx) {
    const issue = props().issue;
    this.work("Updating Linear…", cx, async () => {
      try { await delegate(issue.identifier, name); }
      finally { setShared("linear.changed", Date.now()); }
      notify({ title: name ? `${issue.identifier} delegated to ${name}` : `Agent removed from ${issue.identifier}`, level: "success" });
    });
  }

  factory(agent, checker, manager, cx) {
    const issue = props().issue;
    this.work("Sending to the factory…", cx, async () => {
      const place = await folderFor(issue);
      if (!place?.base) throw new Error("This issue's project isn't set up for the factory.");
      const full = await call("get_issue", { id: issue.identifier });
      const job = JSON.stringify({ id: issue.identifier, title: issue.title, body: full.description ?? "" });
      const r = await exec(`${home()}/.bun/bin/bun`, [`${home()}/Documents/dev/herdr-factory/src/cli.ts`, "submit", job, place.folder, place.base, agent, checker, manager], { timeout: 60000 });
      if (r.code !== 0) throw new Error((/error: (.*)/.exec(r.stderr)?.[1] ?? (r.stderr || r.stdout)).trim().slice(0, 300));
      run("layout.select", { stack: "panel-body", child: "factory" });
      run("layout.show", { id: "panel" });
    });
  }

  render(_cx) {
    const t = theme(), issue = props()?.issue ?? {}, here = checking() ? null : agentFor(issue);
    const item = (id, label, act) => div().id(id).h(28).px(8).flex().flex_none().items_center().rounded(6).cursor_pointer().hover(s => s.bg(t.hover)).on_click(act).child(label);
    const head = label => div().px(8).pt(8).pb(3).text_size(11).text_color(t.dim).child(label);
    const box = v_flex().id("linear-menu").size_full().overflow_y_scroll().p(6).text_size(13).text_color(t.foreground)
      .child(div().px(8).py(4).flex_none().truncate().text_color(t.muted).child(`${issue.identifier ?? ""} ${issue.title ?? ""}`))
      .when(Boolean(this.error), e => e.child(div().px(8).py(4).text_size(12).text_color(t.ansi1).child(this.error)));
    if (this.busy) return box.child(div().p(8).text_color(t.muted).child(this.busy));
    if (this.ask) {
      const { name } = this.ask;
      return box.child(div().p(8).child(name ? `Delegate ${issue.identifier} to ${name}?` : `Remove ${issue.delegate} from ${issue.identifier}?`))
        .child(div().px(8).pb(8).text_size(12).text_color(t.muted).child(name
          ? `This changes the issue for your whole team. ${name} may start right away and may use paid credits.${issue.delegate ? ` It replaces ${issue.delegate}.` : ""}${here ? " An agent is also working on it in Herdr." : ""}`
          : "This changes the issue for your whole team. Work the agent already did stays."))
        .child(h_flex().px(8).gap(8)
          .child(div().id("no").px(12).py(5).rounded(6).border_1().border_color(t.border).cursor_pointer().on_click((_e, cx) => { this.ask = null; cx.notify(); }).child("Cancel"))
          .child(div().id("yes").px(12).py(5).rounded(6).bg(t.solid).text_color(t.solid_foreground).cursor_pointer().on_click((_e, cx) => this.send(name, cx)).child(name ? "Delegate" : "Remove")));
    }
    if (this.checker) return box.child(head(`${this.builder === "auto" ? "Manager picks" : this.builder} builds, ${this.checker} checks. Who manages?`))
      .children([["claude", "Claude"], ["agy", "Antigravity (agy)"], ["none", "No manager"]].filter(([key]) => key !== "none" || this.builder !== "auto").map(([key, label]) => item(`manage-${key}`, label, (_e, cx) => this.factory(this.builder, this.checker, key, cx))))
      .child(item("checker-back", "← Back", (_e, cx) => { this.checker = null; this.error = null; cx.notify(); }));
    if (this.builder) return box.child(head(`${this.builder} builds. Who checks it?`))
      .children([["claude", "Claude"], ["agy", "Antigravity (agy)"]].filter(([key]) => key !== this.builder).map(([key, label]) => item(`check-${key}`, label, (_e, cx) => { this.checker = key; cx.notify(); })))
      .child(item("factory-back", "← Back", (_e, cx) => { this.builder = null; this.error = null; cx.notify(); }));
    const ask = name => (_e, cx) => { this.ask = { name }; this.error = null; cx.notify(); };
    return box
      .when(Boolean(here), e => e.child(item("go", "Go to running agent", () => { this.close(); run("agent.focus", { terminal: here.address }); })))
      .child(head(issue.delegate ? `Start here (${issue.delegate} has it in Linear)` : "Start here"))
      .children(this.known.map(a => item(`start-${a.key}`, a.name, (_e, cx) => this.startHere(a.run, false, cx))))
      .child(item("folder", "Choose another folder…", (_e, cx) => this.startHere(undefined, true, cx)))
      .child(head("Run in factory"))
      .children([["auto", "Manager picks who"], ["claude", "Claude"], ["codex", "Codex"], ["agy", "Antigravity (agy)"], ["omp", "OMP"]].map(([key, label]) => item(`factory-${key}`, `${label} builds…`, (_e, cx) => { this.builder = key; cx.notify(); })))
      .child(head("Delegate in Linear"))
      .children(this.names.filter(n => n !== issue.delegate).map(n => item(`delegate-${n}`, `${n}…`, ask(n))))
      .when(Boolean(issue.delegate), e => e.child(item("remove", `Remove ${issue.delegate}…`, ask(null))));
  }
}
