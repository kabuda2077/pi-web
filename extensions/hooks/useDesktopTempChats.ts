"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDesktopHost } from "@/extensions/lib/desktop-bridge";
import { isUnderTempChatRoot, normalizePathKey } from "@/extensions/lib/path-keys";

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
const reservationUrl = (cwd?: string | null) => {
  const base = `/api/desktop/temp-chats?holder=${encodeURIComponent((cachedHolder ??= resolveHolderName()))}`;
  return cwd ? `${base}&cwd=${encodeURIComponent(cwd)}` : base;
};

export function useDesktopTempChats(sessions: readonly { cwd: string }[]) {
  const [registryCwds, setRegistryCwds] = useState<string[]>([]);
  const [root, setRoot] = useState<string | null>(null);
  const heldCwdRef = useRef<string | null>(null);
  const pendingRef = useRef<Promise<string> | null>(null);
  const rootEpochRef = useRef(0);

  const syncRegistry = useCallback(async (signal?: AbortSignal) => {
    const epoch = rootEpochRef.current;
    try {
      const response = await fetch("/api/desktop/temp-chats", { cache: "no-store", signal });
      if (!response.ok || rootEpochRef.current !== epoch) return;
      const data = (await response.json()) as { root?: unknown; cwds?: unknown };
      if (rootEpochRef.current !== epoch) return;
      if (typeof data.root === "string" && data.root) {
        setRoot(data.root);
      }
      if (!Array.isArray(data.cwds)) return;
      const valid = data.cwds.filter((d): d is string => typeof d === "string");
      setRegistryCwds((prev) => {
        const merged = Array.from(new Set([...prev, ...valid]));
        return merged.length === prev.length ? prev : merged;
      });
    } catch {
      // Best-effort refresh.
    }
  }, []);

  const reserveFresh = useCallback(async (): Promise<string> => {
    const epoch = rootEpochRef.current;
    const response = await fetch(reservationUrl(), { method: "POST" });
    const data = (await response.json()) as { cwd?: string; error?: string };
    if (!response.ok || typeof data.cwd !== "string" || !data.cwd) {
      throw new Error(data.error || `HTTP ${response.status}`);
    }
    setRegistryCwds((prev) => (prev.includes(data.cwd!) ? prev : [...prev, data.cwd!]));
    // If the user switched roots while this request was in flight, re-reserve under the new root.
    if (rootEpochRef.current !== epoch) {
      void fetch(reservationUrl(data.cwd), { method: "DELETE" }).catch(() => {});
      return reserveFresh();
    }
    return data.cwd;
  }, []);

  const prepare = useCallback((): Promise<string> => {
    if (heldCwdRef.current) return Promise.resolve(heldCwdRef.current);
    const epoch = rootEpochRef.current;
    return (pendingRef.current ??= (async () => {
      try {
        const cwd = await reserveFresh();
        if (rootEpochRef.current === epoch) {
          heldCwdRef.current = cwd;
        }
        return cwd;
      } finally {
        if (rootEpochRef.current === epoch) {
          pendingRef.current = null;
        }
      }
    })());
  }, [reserveFresh]);

  /**
   * Consumes the pre-reserved folder for a newly started Quick Chat so a second
   * click immediately after sending always asks the server for a fresh folder
   * instead of handing out a stale cached cwd before `sessions` refreshes.
   */
  const claim = useCallback(async (): Promise<string> => {
    const ready = heldCwdRef.current;
    if (ready) {
      heldCwdRef.current = null;
      return ready;
    }
    const cwd = await prepare();
    if (heldCwdRef.current === cwd) {
      heldCwdRef.current = null;
    }
    return cwd;
  }, [prepare]);

  const updateRoot = useCallback((nextRoot: string) => {
    if (!nextRoot) return;
    setRoot(nextRoot);
    const held = heldCwdRef.current;
    if (held && isUnderTempChatRoot(held, nextRoot)) {
      void syncRegistry();
      return;
    }
    rootEpochRef.current += 1;
    pendingRef.current = null;
    if (held) {
      heldCwdRef.current = null;
      void fetch(reservationUrl(held), { method: "DELETE" }).catch(() => {});
    }
    void syncRegistry();
    void prepare().catch(() => {});
  }, [prepare, syncRegistry]);

  const cwds = useMemo(() => {
    const result: string[] = [];
    const seen = new Set<string>();
    const add = (entry: string | null | undefined) => {
      if (!entry) return;
      const key = normalizePathKey(entry);
      if (seen.has(key)) return;
      seen.add(key);
      result.push(entry);
    };
    for (const entry of registryCwds) add(entry);
    add(root);
    if (root) {
      for (const session of sessions) {
        if (isUnderTempChatRoot(session.cwd, root)) add(session.cwd);
      }
    }
    return result;
  }, [registryCwds, root, sessions]);

  // Load registry and pre-reserve one empty folder on mount so Quick Chat opens instantly.
  useEffect(() => {
    const controller = new AbortController();
    void syncRegistry(controller.signal);
    void prepare().catch(() => {});
    return () => controller.abort();
  }, [prepare, syncRegistry]);

  // Once a session claims the reserved folder externally, clear it and pre-reserve the next.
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
        void fetch(reservationUrl(heldCwdRef.current), { method: "DELETE", keepalive: true }).catch(() => {});
      }
    };
    window.addEventListener("pagehide", release);
    return () => window.removeEventListener("pagehide", release);
  }, []);

  return { cwds, claim, updateRoot };
}
