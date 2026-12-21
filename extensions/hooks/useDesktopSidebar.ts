"use client";

import { useCallback, useMemo } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import {
  useDesktopTempChatCwds,
  usePublishDesktopSidebarSnapshot,
} from "@/extensions/lib/app-bridge";
import { isTempChatCwd } from "@/extensions/lib/path-keys";
import {
  adaptDesktopTreeRows,
  displayDesktopProject,
  filterDesktopProjectChoices,
} from "@/extensions/lib/sidebar-rows";
import { listSessionFamilies, type SessionFamily } from "@/lib/session-family";
import {
  familyIds,
  isFamilyArchived,
  type SidebarListMode,
  type SidebarRow,
} from "@/lib/session-tree";
import type { SessionUiState } from "@/lib/session-ui-state-shared";
import type { SessionInfo } from "@/lib/types";
import { workspaceKeyOf } from "@/lib/workspace-memory";

export type DesktopChatRow = Extract<SidebarRow, { kind: "session" }>;

/**
 * Consolidates all desktop sidebar adaptations (quick-chat filtering, native
 * SessionRow construction for the Chats section, recent-mode labeling, and
 * project-picker aliasing) behind a single hook so upstream
 * `components/SessionSidebar.tsx` stays thin and easy to merge.
 */
export function useDesktopSidebar({
  allSessions,
  currentProject,
  listMode,
  uiState,
  runningIds,
  awaitingIds,
  subagentsActiveIds,
  unreadIds,
  selectedSessionId,
}: {
  allSessions: readonly SessionInfo[];
  currentProject: { key: string; root: string } | null;
  listMode: SidebarListMode;
  uiState: SessionUiState;
  runningIds: ReadonlySet<string>;
  awaitingIds: ReadonlySet<string>;
  subagentsActiveIds: ReadonlySet<string>;
  unreadIds: ReadonlySet<string>;
  selectedSessionId: string | null;
}) {
  const tempChatCwds = useDesktopTempChatCwds();
  const { td } = useDesktopI18n();
  const chatsLabel = td("rail.chats");

  const sidebarSnapshot = useMemo(
    () => ({
      activity: {
        runningSessionIds: runningIds,
        awaitingInputSessionIds: awaitingIds,
        subagentsActiveSessionIds: subagentsActiveIds,
      },
      uiState,
    }),
    [awaitingIds, runningIds, subagentsActiveIds, uiState],
  );
  usePublishDesktopSidebarSnapshot(sidebarSnapshot);

  // Build complete families BEFORE splitting Chats vs Projects so cross-worktree
  // subagents and side chats always stay attached to their parent family.
  const { chatFamilies, chatMemberIds } = useMemo(() => {
    if (tempChatCwds.length === 0 || allSessions.length === 0) {
      return { chatFamilies: [] as SessionFamily[], chatMemberIds: new Set<string>() };
    }
    const families = listSessionFamilies(allSessions);
    const chats: SessionFamily[] = [];
    const memberIds = new Set<string>();
    for (const family of families) {
      if (!isTempChatCwd(family.root.cwd, tempChatCwds)) continue;
      chats.push(family);
      for (const id of familyIds(family)) memberIds.add(id);
    }
    return { chatFamilies: chats, chatMemberIds: memberIds };
  }, [allSessions, tempChatCwds]);

  const sidebarSessions = useMemo(
    () => (
      listMode === "recent"
        ? allSessions
        : allSessions.filter((s) => !chatMemberIds.has(s.id))
    ),
    [allSessions, chatMemberIds, listMode],
  );

  const treeCurrentProject = useMemo(
    () => (currentProject && !isTempChatCwd(currentProject.root, tempChatCwds) ? currentProject : null),
    [currentProject, tempChatCwds],
  );

  // Build full native SessionRow entries for the Chats section so rows reuse
  // pi-web's native [Archive] [⋯] buttons, right-click menu, Undo toast, and
  // inline rename / delete confirmation with zero duplicate menu code.
  const { chatRows, archivedChatCount } = useMemo<{
    chatRows: DesktopChatRow[];
    archivedChatCount: number;
  }>(() => {
    if (chatFamilies.length === 0) return { chatRows: [], archivedChatCount: 0 };
    const live: { family: SessionFamily; pinned: boolean; row: DesktopChatRow }[] = [];
    let archived = 0;
    for (const family of chatFamilies) {
      const ids = familyIds(family);
      const running = ids.some((id) => runningIds.has(id));
      if (isFamilyArchived(family, uiState, runningIds)) {
        archived += 1;
        continue;
      }
      const rootState = uiState.sessions?.[family.root.id];
      const pinned = typeof rootState?.pinnedAt === "number" && Number.isFinite(rootState.pinnedAt);
      const awaiting = ids.some((id) => awaitingIds.has(id));
      const unread = ids.some((id) => unreadIds.has(id));
      const selected = selectedSessionId !== null && ids.includes(selectedSessionId);
      const root = family.root.projectRoot || family.root.cwd;
      const key = workspaceKeyOf(family.root);
      const row: DesktopChatRow = {
        kind: "session",
        key: `session:chat:${family.root.id}`,
        family,
        context: pinned ? "pinned" : "group",
        project: {
          key,
          root,
          name: chatsLabel,
          customName: null,
          pinned: false,
          current: false,
        },
        status: {
          running,
          awaiting,
          unread,
          selected,
          transient: Boolean(family.root.transient),
        },
      };
      live.push({ family, pinned, row });
    }
    live.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (Date.parse(b.family.latestModified) || 0) - (Date.parse(a.family.latestModified) || 0);
    });
    return { chatRows: live.map((entry) => entry.row), archivedChatCount: archived };
  }, [awaitingIds, chatFamilies, chatsLabel, runningIds, selectedSessionId, uiState, unreadIds]);

  const visibleRows = useCallback(
    (rows: readonly SidebarRow[]) =>
      listMode === "recent" || chatRows.length === 0 ? rows : [...chatRows, ...rows],
    [chatRows, listMode],
  );

  // In "recent" mode, sidebarSessions already includes chat sessions, so
  // model.archivedCount already counts them; only add them in "projects" mode.
  const extraArchivedCount = listMode === "recent" ? 0 : archivedChatCount;

  const adaptRows = useCallback(
    (rows: readonly SidebarRow[]) => adaptDesktopTreeRows(rows, listMode, tempChatCwds, chatsLabel),
    [chatsLabel, listMode, tempChatCwds],
  );

  const filterProjects = useCallback(
    <T extends { root: string }>(choices: readonly T[]) => filterDesktopProjectChoices(choices, tempChatCwds),
    [tempChatCwds],
  );

  const displayProject = useCallback(
    <T extends { root: string; alias?: string }>(project: T) =>
      displayDesktopProject(project, tempChatCwds, chatsLabel),
    [chatsLabel, tempChatCwds],
  );

  const slotProps = useMemo(
    () => ({
      listMode,
      chatRows,
    }),
    [chatRows, listMode],
  );

  return useMemo(() => ({
    sidebarSessions,
    treeCurrentProject,
    adaptRows,
    visibleRows,
    extraArchivedCount,
    filterProjects,
    displayProject,
    slotProps,
  }), [
    adaptRows,
    displayProject,
    extraArchivedCount,
    filterProjects,
    sidebarSessions,
    slotProps,
    treeCurrentProject,
    visibleRows,
  ]);
}
