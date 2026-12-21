import { mkdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import lockfile from "proper-lockfile";
import { writePrivateFileAtomicSync } from "../../lib/atomic-file";
import { serializeByKey } from "../../lib/key-serializer";
import { readRegularFileText } from "../../lib/regular-file";

/**
 * Clean-slate unified desktop configuration stored outside ~/.pi/agent/ so
 * pi-web and the pi CLI never see desktop-private files or fields.
 *
 * Location:
 *   - PI_DESKTOP_DATA_DIR/config.json (when set, e.g. in tests or portable runs)
 *   - %APPDATA%/pi-desktop/config.json on Windows
 *   - ~/.config/pi-desktop/config.json elsewhere
 */
export interface DesktopConfig {
  version: 1;
  tempChats: {
    /** Null means use the default chats directory. */
    root: string | null;
    cwds: string[];
  };
  modelImportContextWindows: Record<string, number>;
}

const WRITE_QUEUE = Symbol.for("pi-desktop:config-write-queue");
const MAX_BYTES = 4 * 1024 * 1024;

export function getDesktopDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.PI_DESKTOP_DATA_DIR?.trim()) return resolve(env.PI_DESKTOP_DATA_DIR);
  if (process.platform === "win32" && env.APPDATA?.trim()) return join(env.APPDATA, "pi-desktop");
  return join(homedir(), ".config", "pi-desktop");
}

export function getDesktopConfigPath(dataDir = getDesktopDataDir()): string {
  return join(dataDir, "config.json");
}

export function getDefaultTempChatsRoot(env: NodeJS.ProcessEnv = process.env): string {
  if (env.PI_DESKTOP_DATA_DIR?.trim()) return join(resolve(env.PI_DESKTOP_DATA_DIR), "chats");
  return join(homedir(), "Chats");
}

function emptyConfig(): DesktopConfig {
  return {
    version: 1,
    tempChats: { root: null, cwds: [] },
    modelImportContextWindows: {},
  };
}

function isAbsolutePath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !value.includes("\0") && isAbsolute(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseConfig(raw: unknown): DesktopConfig | null {
  if (!isRecord(raw)) return null;
  const tempRaw = isRecord(raw.tempChats) ? raw.tempChats : {};
  const root = isAbsolutePath(tempRaw.root) ? tempRaw.root : null;
  const cwds = Array.isArray(tempRaw.cwds) ? tempRaw.cwds.filter(isAbsolutePath) : [];

  const contextWindows: Record<string, number> = {};
  if (isRecord(raw.modelImportContextWindows)) {
    for (const [provider, tokens] of Object.entries(raw.modelImportContextWindows)) {
      if (typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens > 0) {
        Object.defineProperty(contextWindows, provider, {
          value: tokens,
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
    }
  }

  return {
    version: 1,
    tempChats: { root, cwds },
    modelImportContextWindows: contextWindows,
  };
}

function backUpCorruptConfig(filePath: string): void {
  const backup = `${filePath}.corrupt-${Date.now()}`;
  renameSync(filePath, backup);
  console.warn(`[pi-desktop] ${filePath} could not be parsed; moved to ${backup} and started fresh`);
}

/**
 * Strict read for routes that must not mistake an unreadable or corrupt config
 * for an empty config. Only returns defaults when the file is missing (ENOENT).
 */
export function readDesktopConfigStrict(dataDir = getDesktopDataDir()): DesktopConfig {
  const filePath = getDesktopConfigPath(dataDir);
  const text = readRegularFileText(filePath, MAX_BYTES);
  if (text === undefined) return emptyConfig();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`Desktop config is invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsed = parseConfig(raw);
  if (!parsed) throw new Error("Desktop config root must be a JSON object");
  return parsed;
}

export function readDesktopConfig(dataDir = getDesktopDataDir()): DesktopConfig {
  const filePath = getDesktopConfigPath(dataDir);
  let text: string | undefined;
  try {
    text = readRegularFileText(filePath, MAX_BYTES);
  } catch {
    return emptyConfig();
  }
  if (text === undefined) return emptyConfig();
  try {
    return parseConfig(JSON.parse(text)) ?? emptyConfig();
  } catch {
    return emptyConfig();
  }
}

export async function updateDesktopConfig<T>(
  operation: (config: DesktopConfig, save: () => void) => T | Promise<T>,
  dataDir = getDesktopDataDir(),
): Promise<T> {
  const filePath = getDesktopConfigPath(dataDir);
  return serializeByKey(WRITE_QUEUE, filePath, async () => {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const release = await lockfile.lock(filePath, {
      realpath: false,
      retries: { retries: 10, minTimeout: 25, maxTimeout: 500 },
      onCompromised: (error) => console.warn(`[pi-desktop] config lock compromised: ${error.message}`),
    });
    try {
      // Propagate genuine I/O / oversize errors instead of clobbering the file with empty defaults.
      const text = readRegularFileText(filePath, MAX_BYTES);
      let config: DesktopConfig;
      let corrupt = false;
      if (text === undefined) {
        config = emptyConfig();
      } else {
        try {
          const parsed = parseConfig(JSON.parse(text));
          if (parsed) {
            config = parsed;
          } else {
            corrupt = true;
            config = emptyConfig();
          }
        } catch {
          corrupt = true;
          config = emptyConfig();
        }
      }
      return await operation(config, () => {
        const out = `${JSON.stringify(config, null, 2)}\n`;
        if (Buffer.byteLength(out) > MAX_BYTES) {
          throw new Error("Desktop configuration exceeds maximum size");
        }
        if (corrupt) {
          // Abort the write if the corrupt original cannot be preserved first.
          backUpCorruptConfig(filePath);
          corrupt = false;
        }
        writePrivateFileAtomicSync(filePath, out);
      });
    } finally {
      await release();
    }
  });
}
