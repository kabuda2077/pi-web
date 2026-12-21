export const UPDATE_SNOOZE_STORAGE_KEY = "pi-desktop:update-snooze";
export const UPDATE_SNOOZE_DAYS = 7;
export const UPDATE_SNOOZE_MS = UPDATE_SNOOZE_DAYS * 24 * 60 * 60 * 1000;
export const DESKTOP_REPO_URL = "https://github.com/kabuda2077/pi-web";

export interface UpdateSnoozeRecord {
  version: string;
  until: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^v/i, "");
}

export function releaseTagUrl(version: string): string {
  const clean = normalizeVersion(version);
  return `${DESKTOP_REPO_URL}/releases/tag/desktop-v${encodeURIComponent(clean)}`;
}

export function readUpdateSnooze(storage: StorageLike | null = defaultStorage()): UpdateSnoozeRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(UPDATE_SNOOZE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UpdateSnoozeRecord>;
    if (
      typeof parsed.version !== "string"
      || !parsed.version.trim()
      || typeof parsed.until !== "number"
      || !Number.isFinite(parsed.until)
    ) {
      return null;
    }
    return { version: normalizeVersion(parsed.version), until: parsed.until };
  } catch {
    return null;
  }
}

export function isUpdateSnoozed(
  version: string | null | undefined,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): boolean {
  if (!version) return false;
  const record = readUpdateSnooze(storage);
  if (!record) return false;
  if (now >= record.until) return false;
  return record.version === normalizeVersion(version);
}

export function snoozeUpdateVersion(
  version: string,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): UpdateSnoozeRecord {
  const record: UpdateSnoozeRecord = {
    version: normalizeVersion(version),
    until: now + UPDATE_SNOOZE_MS,
  };
  try {
    storage?.setItem(UPDATE_SNOOZE_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
  return record;
}

export function clearUpdateSnooze(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(UPDATE_SNOOZE_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function updatePercent(downloaded: number, total: number | null): number | null {
  if (total === null || !Number.isFinite(total) || total <= 0) return null;
  if (!Number.isFinite(downloaded) || downloaded < 0) return 0;
  return Math.max(0, Math.min(100, Math.round((downloaded / total) * 100)));
}

export function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
