import path from "node:path";

/** Node test reporter writing one JSON line per failure plus a final totals line. */
export default async function* upstreamReporter(source) {
  const cwd = process.cwd();
  let passed = 0;
  let failed = 0;
  let skipped = 0;

  for await (const event of source) {
    if (event.type === "test:pass") {
      if (event.data.skip) skipped += 1;
      else if (event.data.details?.type !== "suite") passed += 1;
    } else if (event.type === "test:fail") {
      if (event.data.details?.error?.failureType === "subtestsFailed") continue;
      failed += 1;
      const rel = event.data.file ? path.relative(cwd, event.data.file).replaceAll("\\", "/") : "<unknown>";
      const err = event.data.details?.error;
      yield `${JSON.stringify({
        file: rel,
        name: event.data.name,
        code: err?.code ?? err?.failureType ?? "ERR",
        message: String(err?.cause?.message ?? err?.message ?? ""),
      })}\n`;
    }
  }

  yield `${JSON.stringify({ totals: { passed, failed, skipped } })}\n`;
}
