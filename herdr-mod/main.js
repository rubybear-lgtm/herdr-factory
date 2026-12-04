import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { checking, exec, home, notify, run, theme, window } from "herdr";

const BUN = `${home()}/.bun/bin/bun`;
const CLI = `${home()}/Documents/dev/herdr-factory/src/cli.ts`;
const STEPS = ["planning", "building", "publishing", "checking", "verifying", "merging"];
const NAMES = { planning: "Planning", reviewing: "Manager reviewing", building: "Building", publishing: "Opening PR", checking: "Running checks", verifying: "Verifying", merging: "Merging", done: "Merged", needs_human: "Needs you", merged_outside: "Merged outside" };

async function cli(...args) {
  const r = await exec(BUN, [CLI, ...args], { timeout: 30000 });
  if (r.code !== 0) throw new Error((/error: (.*)/.exec(r.stderr)?.[1] ?? (r.stderr || r.stdout)).trim().slice(0, 300) || "The factory didn't answer");
  return r.stdout;
}

export default class Factory extends View {
  init(_props, cx) {
    this.data = null;
    this.open = new Set();
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(4000, cx => { if (window()?.visible !== false) this.refresh(cx); });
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

  button(t, id, label, act) {
    return div().id(id).px(8).py(4).rounded(6).flex_none().text_size(12).bg(t.raised).text_color(this.busy ? t.dim : t.foreground).cursor_pointer()
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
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
        .when(Boolean(d), e => e.child(d.stopped
          ? this.button(t, "factory-resume", "Allow merges", cx => this.act(cx, "resume"))
          : this.button(t, "factory-stop", "Stop merges", cx => this.act(cx, "stop")))))
      .when(Boolean(d?.stopped), e => e.child(div().flex_none().p(10).text_color(t.blocked).child("Stopped. Nothing will merge. Agents already running stay open.")))
      .when(Boolean(this.error), e => e.child(div().flex_none().p(10).text_color(t.blocked).child(`Can't read the factory: ${this.error}`)))
      .child(div().flex_1().min_h(0).child(v_flex().id("factory-list").size_full().overflow_y_scroll().p(10).gap(8)
        .when(!d && !this.error, e => e.child(div().text_color(t.muted).child("Loading…")))
        .when(Boolean(d) && !d.jobs.length, e => e.child(div().text_color(t.muted).child("No jobs yet")))
        .children((d?.jobs ?? []).map(j => this.job(t, j)))));
  }
}
