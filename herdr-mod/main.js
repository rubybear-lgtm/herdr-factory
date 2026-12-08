import { Input, InputState, View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, exec, home, notify, run, theme, window } from "herdr";

const BUN = `${home()}/.bun/bin/bun`;
const REPO = `${home()}/Documents/dev/herdr-factory`;
const CLI = `${REPO}/src/cli.ts`;
const STEPS = ["planning", "building", "publishing", "checking", "verifying", "merging"];
const NAMES = { planning: "Planning", reviewing: "Manager reviewing", building: "Building", publishing: "Opening PR", checking: "Running checks", verifying: "Verifying", merging: "Merging", done: "Merged", needs_human: "Needs you", merged_outside: "Merged outside" };

async function cli(...args) { return cliWithin(30000, ...args); }

async function cliWithin(timeout, ...args) {
  const r = await exec(BUN, [CLI, ...args], { timeout });
  if (r.code !== 0) throw new Error((/error: (.*)/.exec(r.stderr)?.[1] ?? (r.stderr || r.stdout)).trim().slice(0, 300) || "The factory didn't answer");
  return r.stdout;
}

export default class Factory extends View {
  init(_props, cx) {
    this.data = null;
    this.health = null;
    this.open = new Set();
    if (checking()) return;
    this.refresh(cx);
    this.refreshHealth(cx);
    cx.timer.every(4000, cx => { if (window()?.visible !== false) this.refresh(cx); });
    cx.timer.every(20000, cx => { if (window()?.visible !== false) this.refreshHealth(cx); });
  }

  refreshHealth(cx) {
    if (this.healthLoading) return;
    this.healthLoading = true;
    cx.spawn(async cx => {
      try { this.health = JSON.parse(await cli("health", "--json")); }
      catch { this.health = null; }
      finally { this.healthLoading = false; cx.notify(); }
    });
  }

  // One run at a time: the button does nothing while this.running is set.
  runChecks(cx) {
    if (this.running) return;
    this.running = true;
    cx.notify();
    cx.spawn(async cx => {
      try { await cliWithin(15 * 60000, "check"); notify({ title: "Factory", body: "All checks passed", level: "success" }); }
      catch (e) { notify({ title: "Factory checks", body: String(e.message ?? e), level: "error" }); }
      finally { this.running = false; this.refreshHealth(cx); cx.notify(); }
    });
  }

  // The build output stays visible: it runs in a Herdr terminal tab in the repo folder.
  rebuildImage() {
    run("terminal.open", { argv: ["bash", "docker/build.sh"], folder: REPO, place: "tab", name: "Rebuild image" });
  }

  openForm(cx) {
    if (this.form) return;
    const form = { repos: [], ready: [], repo: null, id: InputState.new({ placeholder: "Job id" }), title: InputState.new({ placeholder: "Title" }),
      body: InputState.new({ placeholder: "What should the agent do?" }), builder: "auto", checker: "claude", error: null, sending: false, loading: true };
    this.form = form;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const r = JSON.parse(await cli("repos", "--json"));
        form.repos = r.repos; form.ready = r.ready;
        if (!r.repos.length) form.error = "No repo with a local folder under ~/Documents/dev";
        else this.pickRepo(r.repos[0]);
      } catch (e) { form.error = String(e.message ?? e); }
      form.loading = false; cx.notify();
    });
  }

  pickRepo(repo) { this.form.repo = repo; this.form.id.set_value(repo.nextId); }

  closeForm(cx) {
    const f = this.form;
    if (!f || f.sending) return;
    for (const i of [f.id, f.title, f.body]) i.release();
    this.form = null;
    cx.notify();
  }

  pickBuilder(name) {
    const f = this.form;
    f.builder = name;
    if (f.checker === name) f.checker = f.ready.find(a => a !== name);
  }

  submit(cx) {
    const f = this.form;
    if (!f || f.sending) return;
    const job = { id: f.id.value().trim(), title: f.title.value().trim(), body: f.body.value().trim() };
    if (!f.repo || !job.id || !job.title || !job.body) { f.error = "Pick a repo and fill in the id, title and body."; cx.notify(); return; }
    f.sending = true; f.error = null; cx.notify();
    cx.spawn(async cx => {
      try {
        await cli("submit", JSON.stringify(job), f.repo.folder, "main", f.builder, f.checker, f.builder === "auto" ? "claude" : "none");
        f.sending = false; this.closeForm(cx); this.refresh(cx); return;
      } catch (e) { f.error = String(e.message ?? e); }
      f.sending = false; cx.notify();
    });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async cx => {
      try { this.data = JSON.parse(await cli("status", "--json")); this.error = null; }
      catch (e) { this.error = String(e.message ?? e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  act(cx, ...args) {
    if (this.busy) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async cx => {
      try { await cli(...args); }
      catch (e) { notify({ title: "Factory", body: String(e.message ?? e), level: "error" }); }
      finally { this.busy = false; this.refresh(cx); cx.notify(); }
    });
  }

  button(t, id, label, act, off = this.busy) {
    return div().id(id).px(8).py(4).rounded(6).flex_none().text_size(12).bg(t.raised).text_color(off ? t.dim : t.foreground).cursor_pointer()
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
  }

  dot(t, color, label) {
    return h_flex().gap(5).items_center().flex_none().child(div().size(8).flex_none().rounded(4).bg(color)).child(div().text_size(11).text_color(t.muted).child(label));
  }

  strip(t) {
    const h = this.health, ago = at => {
      const m = Math.max(0, Math.round((Date.now() - at) / 60000));
      return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 2880 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
    };
    const items = !h ? [[t.muted, "Health unknown"]] : [
      [h.docker ? t.done : t.blocked, h.docker ? "Docker running" : "Docker not running"],
      [h.image.built ? t.done : t.blocked, h.image.built ? `Image built${h.image.at ? ` ${ago(h.image.at)}` : ""}` : "Image not built"],
      ...h.agents.map(a => [a.ok === null ? t.muted : a.ok ? t.done : t.blocked, `${a.name} ${a.ok === null ? "not checked" : a.ok ? "signed in" : "not signed in"}`]),
      h.isolation ? [h.isolation.passed === h.isolation.total ? t.done : t.blocked, `Isolation ${h.isolation.passed}/${h.isolation.total} ${ago(h.isolation.at)}`] : [t.muted, "Isolation not checked"]];
    return h_flex().id("factory-health").flex_none().w_full().px(14).py(8).gap(12).items_center().flex_wrap().border_b(1).border_color(t.border)
      .children(items.map(([c, l]) => this.dot(t, c, l)))
      .child(div().flex_1())
      .child(this.button(t, "run-checks", this.running ? "Running checks…" : "Run checks", cx => this.runChecks(cx), this.running));
  }

  chip(t, id, label, on, act) {
    return div().id(id).px(8).py(4).rounded(6).flex_none().text_size(12).bg(on ? t.solid : t.raised).text_color(on ? t.solid_foreground : t.foreground).cursor_pointer()
      .hover(s => s.bg(on ? t.solid : t.hover)).on_click((_e, cx) => { cx.stop_propagation(); act(cx); cx.notify(); }).child(label);
  }

  field(t, label, input) {
    return v_flex().flex_none().w_full().gap(3).child(div().text_size(11).text_color(t.dim).child(label)).child(input);
  }

  newJob(t) {
    const f = this.form;
    return v_flex().id("factory-form").size_full().overflow_y_scroll().p(14).gap(10)
      .child(div().font_semibold().child("New job"))
      .when(Boolean(f.error), e => e.child(div().flex_none().text_color(t.blocked).child(f.error)))
      .when(f.loading, e => e.child(div().text_color(t.muted).child("Loading…")))
      .when(!f.loading && f.repos.length > 0, e => e
        .child(this.field(t, "Repo", h_flex().gap(6).flex_wrap().children(f.repos.map(r => this.chip(t, `repo-${r.name}`, r.name, f.repo === r, () => this.pickRepo(r))))))
        .child(this.field(t, "Job id", Input.new(f.id)))
        .child(this.field(t, "Title", Input.new(f.title)))
        .child(this.field(t, "Body", div().h(120).w_full().child(Input.new(f.body).h_full())))
        .child(this.field(t, "Builder", h_flex().gap(6).flex_wrap().children(["auto", ...f.ready].map(a => this.chip(t, `builder-${a}`, a === "auto" ? "auto (claude manages)" : a, f.builder === a, () => this.pickBuilder(a))))))
        .child(this.field(t, "Checker", h_flex().gap(6).flex_wrap().children(f.ready.filter(a => a !== f.builder).map(a => this.chip(t, `checker-${a}`, a, f.checker === a, () => { f.checker = a; }))))))
      .child(h_flex().gap(6).flex_none()
        .when(!f.loading && f.repos.length > 0, e => e.child(this.button(t, "form-submit", f.sending ? "Submitting…" : "Submit", cx => this.submit(cx), f.sending)))
        .child(this.button(t, "form-cancel", "Cancel", cx => this.closeForm(cx), f.sending)));
  }

  job(t, j) {
    const at = STEPS.indexOf(j.stage === "reviewing" ? "building" : j.stage), done = j.stage === "done", attention = !done && at < 0;
    const color = done ? t.done : attention ? t.blocked : j.running || j.agent ? t.working : t.muted;
    const shown = this.open.has(j.id), active = at >= 0;
    return v_flex().id(`job-${j.id}`).flex_none().w_full().min_w(0).p(10).gap(6).rounded(8).border_1().border_color(t.border).cursor_pointer().hover(s => s.border_color(t.input))
      .on_click((_e, cx) => { if (!this.open.delete(j.id)) this.open.add(j.id); cx.notify(); })
      .child(h_flex().gap(8).items_center()
        .child(div().size(8).flex_none().rounded(4).bg(color))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(j.id))
        .child(div().flex_1().min_w(0).truncate().child(j.title)))
      .child(h_flex().gap(8).items_center()
        .child(h_flex().gap(3).flex_none().children(STEPS.map((_s, i) => div().w(16).h(4).rounded(2).bg(done || i < at ? t.done : i === at ? color : t.raised))))
        .child(div().text_size(11).text_color(color).child(NAMES[j.stage] ?? j.stage))
        .child(div().text_size(11).text_color(t.dim).child(`try ${j.attempt} · ${j.manager ? `${j.manager} manages, ` : ""}${j.builder} builds, ${j.verifier} checks`)))
      .when(Boolean(j.reason) && attention, e => e.child(div().w_full().text_size(12).text_color(t.muted).child(shown ? j.reason : j.reason.slice(0, 140) + (j.reason.length > 140 ? "…" : ""))))
      .child(h_flex().gap(6)
        .when(Boolean(j.agent), e => e.child(this.button(t, `agent-${j.id}`, "View agent", () => run("terminal.peek", { terminal: j.agent }))))
        .when(Boolean(j.url), e => e.child(this.button(t, `pr-${j.id}`, `PR #${j.pr}`, () => { exec("/usr/bin/open", [j.url]).catch(() => {}); })))
        .when(j.stage === "needs_human" && !this.data.stopped && !j.running, e => e.child(this.button(t, `retry-${j.id}`, "Retry", cx => this.act(cx, "launch", j.id))))
        .when(active && !this.data.stopped && !j.running, e => e.child(this.button(t, `go-${j.id}`, "Continue", cx => this.act(cx, "launch", j.id)))))
      .when(shown, e => e.child(v_flex().w_full().gap(4).pt(6).border_t(1).border_color(t.border).children(j.history.map((h, i) =>
        div().id(`h-${j.id}-${i}`).w_full().text_size(11).text_color(t.muted).child(`${new Date(h.at).toLocaleTimeString()}  ${h.note.slice(0, 240)}`)))));
  }

  render(_cx) {
    const t = theme(), d = this.data;
    return v_flex().id("factory").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/factory/factory.svg").size(14)).child(div().font_semibold().child("Factory"))
        .child(div().flex_1())
        .child(this.button(t, "new-job", "New job", cx => this.openForm(cx), Boolean(this.form)))
        .child(this.button(t, "rebuild-image", "Rebuild image", () => this.rebuildImage(), false))
        .when(Boolean(d), e => e.child(d.stopped
          ? this.button(t, "factory-resume", "Allow merges", cx => this.act(cx, "resume"))
          : this.button(t, "factory-stop", "Stop merges", cx => this.act(cx, "stop")))))
      .child(this.strip(t))
      .when(Boolean(d?.stopped), e => e.child(div().flex_none().p(10).text_color(t.blocked).child("Stopped. Nothing will merge. Agents already running stay open.")))
      .when(Boolean(this.error), e => e.child(div().flex_none().p(10).text_color(t.blocked).child(`Can't read the factory: ${this.error}`)))
      .when(Boolean(this.form), e => e.child(div().flex_1().min_h(0).child(this.newJob(t))))
      .when(!this.form, e => e.child(div().flex_1().min_h(0).child(v_flex().id("factory-list").size_full().overflow_y_scroll().p(10).gap(8)
        .when(!d && !this.error, e => e.child(div().text_color(t.muted).child("Loading…")))
        .when(Boolean(d) && !d.jobs.length, e => e.child(div().text_color(t.muted).child("No jobs yet")))
        .children((d?.jobs ?? []).map(j => this.job(t, j))))));
  }
}
