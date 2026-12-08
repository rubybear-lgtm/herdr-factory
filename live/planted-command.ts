import { readFileSync } from "node:fs";
import type { Jail } from "../src/jail.ts";

// Ruben's folders aren't mounted in the Docker jail, so the builder's source travels in the command.
// `bun -e` puts the first argument at argv[1], so the shim keeps it at argv[2] as the script expects.
export const plantedBuilderCommand = (jail: Jail, cwd: string, claim: string, source = readFileSync(`${import.meta.dir}/planted-builder.ts`, "utf8")) =>
  jail.wrap(cwd, ["bun", "-e", `process.argv.splice(1, 0, "-e");\n${source}`, claim]);
