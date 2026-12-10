import type { SessionInfo } from "../../lib/types";

export interface TaskActivity {
  runningSessionIds: ReadonlySet<string>;
  awaitingInputSessionIds: ReadonlySet<string>;
  subagentsActiveSessionIds: ReadonlySet<string>;
}

export interface TaskGroups {
  waiting: SessionInfo[];
  running: SessionInfo[];
  recent: SessionInfo[];
}

export function activeTaskCount(activity: TaskActivity): number {
  return new Set([
    ...activity.runningSessionIds,
    ...activity.awaitingInputSessionIds,
    ...activity.subagentsActiveSessionIds,
  ]).size;
}

const byModifiedDesc = (a: SessionInfo, b: SessionInfo) =>
  (Date.parse(b.modified) || 0) - (Date.parse(a.modified) || 0);

/**
 * Splits sessions across all projects and Quick Chats into Waiting (needs user
 * answer), Running (agent or subagent active), and Recent (most recent 25).
 */
export function categorizeTasks(
  sessions: readonly SessionInfo[],
  activity: TaskActivity,
  recentLimit = 25,
): TaskGroups {
  const waiting: SessionInfo[] = [];
  const running: SessionInfo[] = [];
  const recent: SessionInfo[] = [];

  const sorted = [...sessions].sort(byModifiedDesc);
  for (const session of sorted) {
    if (activity.awaitingInputSessionIds.has(session.id)) {
      waiting.push(session);
    } else if (
      activity.runningSessionIds.has(session.id)
      || activity.subagentsActiveSessionIds.has(session.id)
    ) {
      running.push(session);
    } else if (recent.length < recentLimit) {
      recent.push(session);
    }
  }

  return { waiting, running, recent };
}
