import { randomUUID } from "node:crypto";
import { accessSync, constants, mkdirSync, opendirSync, realpathSync, rmdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import {
  getDefaultTempChatsRoot,
  getDesktopDataDir,
  readDesktopConfig,
  updateDesktopConfig,
} from "./desktop-config";
import { isTempChatCwd, normalizePathKey } from "./path-keys";

export { isTempChatCwd, normalizePathKey };

export interface TempChatsState {
  root: string;
  cwds: string[];
}

export class TempChatRootError extends Error {}

const HELD_SYMBOL = Symbol.for("pi-desktop:temp-chats-held");
const MAX_HOLDERS = 20;

function holders(): Map<string, string> {
  const g = globalThis as { [HELD_SYMBOL]?: Map<string, string> };
  return (g[HELD_SYMBOL] ??= new Map());
}

function formatTempChatBaseName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

function isEmptyDirectory(dirPath: string): boolean {
  try {
    const dir = opendirSync(dirPath);
    try {
      return dir.readSync() === null;
    } finally {
      dir.closeSync();
    }
  } catch {
    return false;
  }
}

export function readTempChats(dataDir = getDesktopDataDir()): TempChatsState {
  const config = readDesktopConfig(dataDir);
  return {
    root: config.tempChats.root ?? getDefaultTempChatsRoot(),
    cwds: config.tempChats.cwds,
  };
}

export async function setTempChatRoot(
  root: unknown,
  dataDir = getDesktopDataDir(),
): Promise<{ root: string }> {
  if (typeof root !== "string" || !root || root.includes("\0") || !isAbsolute(root)) {
    throw new TempChatRootError("Select an absolute directory path");
  }
  let canonical: string;
  try {
    canonical = realpathSync.native(root);
    if (!statSync(canonical).isDirectory()) throw new Error("not a directory");
    accessSync(canonical, constants.R_OK | constants.W_OK | constants.X_OK);
  } catch {
    throw new TempChatRootError("Select an existing, writable directory");
  }

  return updateDesktopConfig((config, save) => {
    if (config.tempChats.root !== canonical) {
      config.tempChats.root = canonical;
      save();
      const newRootKey = normalizePathKey(canonical);
      const holds = holders();
      for (const [name, folder] of holds) {
        if (normalizePathKey(dirname(folder)) !== newRootKey) {
          holds.delete(name);
        }
      }
    }
    return { root: canonical };
  }, dataDir);
}

/**
 * Reserves an empty directory for the next chat started by `holder`.
 * Reuses the holder's existing empty folder, else scans newest-first for any
 * unused empty folder under the active root, else creates `YYYY-MM-DD-HHmm`.
 */
export async function reserveTempChat(
  isUsed: (cwd: string) => boolean,
  holder?: string,
  dataDir = getDesktopDataDir(),
): Promise<{ cwd: string }> {
  return updateDesktopConfig((config, save) => {
    const usingDefault = config.tempChats.root === null;
    const configuredRoot = config.tempChats.root ?? getDefaultTempChatsRoot();
    if (usingDefault) {
      mkdirSync(configuredRoot, { recursive: true, mode: 0o700 });
    }
    const root = realpathSync.native(configuredRoot);
    const rootKey = normalizePathKey(root);
    const holds = holders();
    const holderKey = holder || `anonymous:${randomUUID()}`;
    const previouslyHeld = holds.get(holderKey);
    holds.delete(holderKey);
    const heldByOthers = new Set(holds.values());

    const isFree = (dir: string) =>
      normalizePathKey(dirname(dir)) === rootKey && !isUsed(dir) && isEmptyDirectory(dir);

    let chosen: string | undefined;
    if (previouslyHeld) {
      chosen = config.tempChats.cwds.find(
        (dir) => normalizePathKey(dir) === previouslyHeld && isFree(dir),
      );
    }
    // Scan newest-first so historical non-empty chats do not slow down reuse checks.
    if (!chosen) {
      for (let i = config.tempChats.cwds.length - 1; i >= 0; i -= 1) {
        const candidate = config.tempChats.cwds[i];
        if (!heldByOthers.has(normalizePathKey(candidate)) && isFree(candidate)) {
          chosen = candidate;
          break;
        }
      }
    }

    if (!chosen) {
      const base = formatTempChatBaseName();
      for (let suffix = 1; ; suffix += 1) {
        const candidate = join(root, suffix === 1 ? base : `${base}-${suffix}`);
        try {
          mkdirSync(candidate, { mode: 0o700 });
          chosen = candidate;
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException)?.code === "EEXIST" && suffix < 1000) continue;
          throw error;
        }
      }
      try {
        config.tempChats.cwds.push(chosen);
        save();
      } catch (error) {
        try {
          rmdirSync(chosen);
        } catch {
          // Preserve original save error.
        }
        throw error;
      }
    }

    while (holds.size >= MAX_HOLDERS) {
      const oldest = holds.keys().next().value;
      if (oldest === undefined) break;
      holds.delete(oldest);
    }
    holds.set(holderKey, normalizePathKey(chosen));
    return { cwd: chosen };
  }, dataDir);
}

export function releaseTempChat({ holder, cwd }: { holder?: string | null; cwd?: string | null }): void {
  const holds = holders();
  if (cwd) {
    const key = normalizePathKey(cwd);
    if (holder) {
      if (holds.get(holder) === key) holds.delete(holder);
      return;
    }
    for (const [name, folder] of holds) {
      if (folder === key) holds.delete(name);
    }
    return;
  }
  if (holder) holds.delete(holder);
}
