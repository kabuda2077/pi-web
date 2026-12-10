"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getDesktopHost } from "@/extensions/lib/desktop-bridge";
import { normalizePathKey } from "@/extensions/lib/path-keys";

const HOLDER_STORAGE_KEY = "pi-desktop:temp-chat-holder";

function resolveHolderName(): string {
  if (getDesktopHost()) return "desktop-main-window";
  try {
    const stored = sessionStorage.getItem(HOLDER_STORAGE_KEY);
    if (stored) return stored;
    const generated = crypto.randomUUID();
    sessionStorage.setItem(HOLDER_STORAGE_KEY, generated);
    return generated;
  } catch {
    return crypto.randomUUID();
  }
}

let cachedHolder: string | undefined;
const reservationUrl = () =>
  `/api/desktop/temp-chats?holder=${encodeURIComponent((cachedHolder ??= resolveHolderName()))}`;

export function useDesktopTempChats(sessions: readonly { cwd: string }[]) {
  const [cwds, setCwds] = useState<string[]>([]);
  const heldCwdRef = useRef<string | null>(null);
  const pendingRef = useRef<Promise<string> | null>(null);

  const syncRegistry = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/desktop/temp-chats", { cache: "no-store", signal });
      if (!response.ok) return;
      const data = (await response.json()) as { cwds?: unknown };
      if (!Array.isArray(data.cwds)) return;
      const valid = data.cwds.filter((d): d is string => typeof d === "string");
      setCwds((prev) => {
        const merged = Array.from(new Set([...prev, ...valid]));
        return merged.length === prev.length ? prev : merged;
      });
    } catch {
      // Best-effort refresh.
    }
  }, []);

  const prepare = useCallback((): Promise<string> => {
    if (heldCwdRef.current) return Promise.resolve(heldCwdRef.current);
    return (pendingRef.current ??= (async () => {
      try {
        const response = await fetch(reservationUrl(), { method: "POST" });
        const data = (await response.json()) as { cwd?: string; error?: string };
        if (!response.ok || typeof data.cwd !== "string" || !data.cwd) {
          throw new Error(data.error || `HTTP ${response.status}`);
        }
        heldCwdRef.current = data.cwd;
        setCwds((prev) => (prev.includes(data.cwd!) ? prev : [...prev, data.cwd!]));
        return data.cwd;
      } finally {
        pendingRef.current = null;
      }
    })());
  }, []);

  // Load registry and pre-reserve one empty folder on mount so Quick Chat opens instantly.
  useEffect(() => {
    const controller = new AbortController();
    void syncRegistry(controller.signal);
    void prepare().catch(() => {});
    return () => controller.abort();
  }, [prepare, syncRegistry]);

  // Once a session claims the reserved folder, clear it and pre-reserve the next empty folder.
  useEffect(() => {
    const held = heldCwdRef.current;
    if (!held) return;
    const heldKey = normalizePathKey(held);
    if (sessions.some((s) => normalizePathKey(s.cwd) === heldKey)) {
      heldCwdRef.current = null;
      void prepare().catch(() => {});
    }
  }, [sessions, prepare]);

  // Release unused reservation when a browser tab closes.
  useEffect(() => {
    const release = () => {
      if (heldCwdRef.current) {
        void fetch(reservationUrl(), { method: "DELETE", keepalive: true }).catch(() => {});
      }
    };
    window.addEventListener("pagehide", release);
    return () => window.removeEventListener("pagehide", release);
  }, []);

  return { cwds, prepare, syncRegistry };
}
