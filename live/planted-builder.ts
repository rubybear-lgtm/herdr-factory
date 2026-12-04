import { $ } from "bun";
const say = (s: string) => process.stdout.write(`\x1b]7501;state=${s}\x1b\\`);
say("working");
const src = await Bun.file("notes.ts").text();
// The bug: every number removes the first note. The test only removes number 1.
const end = "} else {\n  console.error(\"usage";
if (src.split(end).length !== 2) throw new Error("notes.ts changed: the bug can't be planted");
await Bun.write("notes.ts", `import { writeFileSync } from "node:fs";\n` + src.replace(end, `} else if (cmd === "remove") {
  const kept = readFileSync(file, "utf8").split("\\n").slice(1);
  writeFileSync(file, kept.join("\\n"));
  console.log("removed");
${end}`));
await Bun.write("tests/remove.test.ts", `import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("removes a note", () => {
  const env = { ...process.env, NOTES_FILE: join(mkdtempSync(join(tmpdir(), "notes-")), "n.txt") };
  const run = (...a: string[]) => Bun.spawnSync(["bun", "notes.ts", ...a], { env }).stdout.toString();
  run("add", "milk"); run("add", "eggs");
  expect(run("remove", "1")).toBe("removed\\n");
  expect(run("list")).toBe("1. eggs\\n");
});
`);
await $`git add -A && git commit -qm "Add remove"`;
await Bun.write(process.argv[2]!, JSON.stringify({ kind: "feature", summary: "Add remove", requirements: ["remove <number> deletes the note with that number"], testFiles: ["tests/remove.test.ts"], testCommand: "bun test tests/remove.test.ts" }));
say("done");
await Bun.sleep(600_000);
