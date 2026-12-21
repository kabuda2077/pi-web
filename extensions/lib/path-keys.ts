/** Browser- and Node-safe path normalization helpers for desktop session matching. */

export function normalizePathKey(value: string): string {
  const trimmed = value.replace(/[\\/]+$/, "");
  const canonical = trimmed || value;
  const isWin =
    (typeof process !== "undefined" && process.platform === "win32")
    || /^[a-zA-Z]:[\\/]/.test(canonical);
  return isWin ? canonical.replaceAll("/", "\\").toLowerCase() : canonical;
}

function parentPathKey(normalized: string): string | null {
  const sep = normalized.includes("\\") ? "\\" : "/";
  const idx = normalized.lastIndexOf(sep);
  if (idx <= 0) return null;
  return normalized.slice(0, idx);
}

/** Recognizes `root` itself or any direct child directory under `root`. */
export function isUnderTempChatRoot(cwd: string, root: string | null | undefined): boolean {
  if (!cwd || !root) return false;
  const target = normalizePathKey(cwd);
  const rootKey = normalizePathKey(root);
  return target === rootKey || parentPathKey(target) === rootKey;
}

/** Recognizes a chat directory registered in desktop config.json or under tempChats.root. */
export function isTempChatCwd(
  cwd: string,
  cwds: readonly string[],
  root?: string | null,
): boolean {
  if (!cwd) return false;
  if (isUnderTempChatRoot(cwd, root)) return true;
  if (cwds.length === 0) return false;
  const target = normalizePathKey(cwd);
  return cwds.some((entry) => normalizePathKey(entry) === target);
}
