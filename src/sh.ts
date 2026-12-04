export interface Result { code: number; out: string; err: string }

export async function sh(argv: string[], cwd?: string, timeoutMs = 120_000): Promise<Result> {
  const p = Bun.spawn(argv, { cwd, stdout: "pipe", stderr: "pipe", stdin: "ignore", timeout: timeoutMs });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out.trim(), err: err.trim() };
}

export async function must(argv: string[], cwd?: string, timeoutMs?: number): Promise<string> {
  const r = await sh(argv, cwd, timeoutMs);
  if (r.code !== 0) throw new Error(`${argv.join(" ")} failed (${r.code}): ${r.err || r.out}`);
  return r.out;
}
