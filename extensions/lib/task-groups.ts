import { listSessionFamilies, type SessionFamily } from "../../lib/session-family";
import { familyIds, isFamilyArchived } from "../../lib/session-tree";
import { emptySessionUiState, type SessionUiState } from "../../lib/session-ui-state-shared";
import type { SessionInfo } from "../../lib/types";

export interface TaskActivity {
  runningSessionIds: ReadonlySet<string>;
  awaitingInputSessionIds: ReadonlySet<string>;
  subagentsActiveSessionIds: ReadonlySet<string>;
}

export interface TaskGroups {
  waiting: SessionFamily[];
  running: SessionFamily[];
  recent: SessionFamily[];
}

const EMPTY_UI_STATE = emptySessionUiState();

function hasAny(ids: readonly string[], set: ReadonlySet<string>): boolean {
  return set.size > 0 && ids.some((id) => set.has(id));
}

export function activeTaskCount(
  activity: TaskActivity,
  sessions?: readonly SessionInfo[],
): number {
  if (sessions && sessions.length > 0) {
    let count = 0;
    for (const family of listSessionFamilies(sessions)) {
      const ids = familyIds(family);
      if (
        hasAny(ids, activity.awaitingInputSessionIds)
        || hasAny(ids, activity.runningSessionIds)
        || hasAny(ids, activity.subagentsActiveSessionIds)
      ) {
        count += 1;
      }
    }
    return count;
  }
  return new Set([
    ...activity.runningSessionIds,
    ...activity.awaitingInputSessionIds,
    ...activity.subagentsActiveSessionIds,
  ]).size;
}

const byLatestModifiedDesc = (a: SessionFamily, b: SessionFamily) =>
  (Date.parse(b.latestModified) || 0) - (Date.parse(a.latestModified) || 0);

/**
 * Groups live session families across all projects and Quick Chats into:
 * - Waiting (any member needs user input)
 * - Running (any member or subagent is active)
 * - Recent (up to `recentLimit` non-archived families by latest activity)
 *
 * Reuses pi-web's native family folding (subagents and side chats fold into
 * their parent family) and archive predicate.
 */
export function categorizeTasks(
  sessions: readonly SessionInfo[],
  activity: TaskActivity,
  recentLimit = 25,
  uiState: SessionUiState = EMPTY_UI_STATE,
): TaskGroups {
  const waiting: SessionFamily[] = [];
  const running: SessionFamily[] = [];
  const recent: SessionFamily[] = [];

  const families = listSessionFamilies(sessions).sort(byLatestModifiedDesc);
  for (const family of families) {
    const ids = familyIds(family);
    if (hasAny(ids, activity.awaitingInputSessionIds)) {
      waiting.push(family);
    } else if (
      hasAny(ids, activity.runningSessionIds)
      || hasAny(ids, activity.subagentsActiveSessionIds)
    ) {
      running.push(family);
    } else if (
      recent.length < recentLimit
      && !isFamilyArchived(family, uiState, activity.runningSessionIds)
    ) {
      recent.push(family);
    }
  }

  return { waiting, running, recent };
}
