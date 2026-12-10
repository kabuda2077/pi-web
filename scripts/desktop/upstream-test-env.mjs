import fs from "node:fs";
import path from "node:path";

const cacheRoot = path.resolve(import.meta.dirname, "..", "..", "node_modules", ".cache");

/**
 * Runs a callback with an isolated HOME / USERPROFILE / TEMP directory outside
 * the user's Windows profile (C:\Users\<name>), preventing ambient
 * ~/.agents/skills or ~/.pi state from tripping upstream trust or config tests.
 */
export async function withUpstreamTestEnv(fn) {
  fs.mkdirSync(cacheRoot, { recursive: true });
  const root = fs.mkdtempSync(path.join(cacheRoot, "pi-upstream-test-"));
  const home = path.join(root, "home");
  const temp = path.join(root, "tmp");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(temp, { recursive: true });

  const env = { ...process.env };
  for (const key of ["HOME", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "TEMP", "TMP", "TMPDIR", "PI_CODING_AGENT_DIR", "PI_DESKTOP_DATA_DIR"]) {
    delete env[key];
  }
  env.HOME = home;
  env.USERPROFILE = home;
  env.TEMP = temp;
  env.TMP = temp;
  env.TMPDIR = temp;
  if (process.platform === "win32") {
    const parsed = path.parse(home);
    env.HOMEDRIVE = parsed.root.replace(/[\\/]+$/, "");
    env.HOMEPATH = home.slice(env.HOMEDRIVE.length);
  }

  try {
    return await fn(env);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
