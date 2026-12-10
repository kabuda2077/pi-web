/** Browser- and Node-safe path normalization helpers for desktop session matching. */

export function normalizePathKey(value: string): string {
  const trimmed = value.replace(/[\\/]+$/, "");
  const canonical = trimmed || value;
  const isWin =
    (typeof process !== "undefined" && process.platform === "win32")
    || /^[a-zA-Z]:[\\/]/.test(canonical);
  return isWin ? canonical.replaceAll("/", "\\").toLowerCase() : canonical;
}

/** Recognizes a chat directory registered in desktop config.json. */
export function isTempChatCwd(cwd: string, cwds: readonly string[]): boolean {
  if (!cwd || cwds.length === 0) return false;
  const target = normalizePathKey(cwd);
  return cwds.some((entry) => normalizePathKey(entry) === target);
}
