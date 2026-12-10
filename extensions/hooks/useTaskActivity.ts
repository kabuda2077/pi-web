"use client";

import { useEffect, useState } from "react";
import type { TaskActivity } from "@/extensions/lib/task-groups";

interface RunningResponse {
  runningSessionIds?: string[];
  awaitingInputSessionIds?: string[];
  subagentsActiveSessionIds?: string[];
}

const POLL_MS = 3000;

function sameSet(prev: ReadonlySet<string>, next: readonly string[]): Set<string> {
  if (prev.size === next.length && next.every((id) => prev.has(id))) {
    return prev as Set<string>;
  }
  return new Set(next);
}

/**
 * Independently polls /api/agent/running for the outer DesktopFrame's Tasks
 * badge and TasksView, avoiding any coupling into SessionSidebar's internals.
 */
export function useTaskActivity(): TaskActivity {
  const [activity, setActivity] = useState<TaskActivity>(() => ({
    runningSessionIds: new Set(),
    awaitingInputSessionIds: new Set(),
    subagentsActiveSessionIds: new Set(),
  }));

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      if (!active) return;
      if (document.visibilityState === "visible") {
        try {
          const response = await fetch("/api/agent/running", { cache: "no-store" });
          if (response.ok) {
            const data = (await response.json()) as RunningResponse;
            const running = Array.isArray(data.runningSessionIds) ? data.runningSessionIds : [];
            const awaiting = Array.isArray(data.awaitingInputSessionIds) ? data.awaitingInputSessionIds : [];
            const subagents = Array.isArray(data.subagentsActiveSessionIds) ? data.subagentsActiveSessionIds : [];
            if (active) {
              setActivity((prev) => {
                const nextRunning = sameSet(prev.runningSessionIds, running);
                const nextAwaiting = sameSet(prev.awaitingInputSessionIds, awaiting);
                const nextSubagents = sameSet(prev.subagentsActiveSessionIds, subagents);
                if (
                  nextRunning === prev.runningSessionIds
                  && nextAwaiting === prev.awaitingInputSessionIds
                  && nextSubagents === prev.subagentsActiveSessionIds
                ) {
                  return prev;
                }
                return {
                  runningSessionIds: nextRunning,
                  awaitingInputSessionIds: nextAwaiting,
                  subagentsActiveSessionIds: nextSubagents,
                };
              });
            }
          }
        } catch {
          // Transient fetch errors are retried on the next tick.
        }
      }
      if (active) timer = setTimeout(poll, POLL_MS);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        if (timer) clearTimeout(timer);
        void poll();
      }
    };

    void poll();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return activity;
}
