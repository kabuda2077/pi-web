"use client";

import { useCallback, useMemo } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopTempChatCwds } from "@/extensions/lib/app-bridge";
import { isTempChatCwd } from "@/extensions/lib/path-keys";
import {
  adaptDesktopTreeRows,
  displayDesktopProject,
  filterDesktopProjectChoices,
} from "@/extensions/lib/sidebar-rows";
import type { SidebarListMode, SidebarRow } from "@/lib/session-tree";
import type { SessionInfo } from "@/lib/types";

export interface DesktopSidebarActions {
  onRenameSession: (session: SessionInfo, nextName: string) => Promise<void>;
  onArchiveSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
}

/**
 * Consolidates all desktop sidebar adaptations (quick-chat filtering, recent-mode
 * labeling, project-picker aliasing, and quick-chat row actions) behind a single hook
 * so upstream `components/SessionSidebar.tsx` stays thin and easy to merge.
 */
export function useDesktopSidebar({
  allSessions,
  currentProject,
  listMode,
  archivedSessionIds,
  onReloadSessions,
  onSessionDeleted,
  onArchiveSession,
}: {
  allSessions: readonly SessionInfo[];
  currentProject: { key: string; root: string } | null;
  listMode: SidebarListMode;
  archivedSessionIds: ReadonlySet<string>;
  onReloadSessions: () => unknown;
  onSessionDeleted?: (id: string) => void;
  onArchiveSession: (sessionId: string) => void;
}) {
  const tempChatCwds = useDesktopTempChatCwds();
  const { td } = useDesktopI18n();
  const chatsLabel = td("rail.chats");

  const sidebarSessions = useMemo(
    () => (listMode === "recent" ? allSessions : allSessions.filter((s) => !isTempChatCwd(s.cwd, tempChatCwds))),
    [allSessions, listMode, tempChatCwds],
  );

  const treeCurrentProject = useMemo(
    () => (currentProject && !isTempChatCwd(currentProject.root, tempChatCwds) ? currentProject : null),
    [currentProject, tempChatCwds],
  );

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

  const onRenameSession = useCallback(
    async (session: SessionInfo, nextName: string) => {
      const trimmed = nextName.trim();
      if (trimmed === (session.name ?? "")) return;
      try {
        await fetch(`/api/sessions/${encodeURIComponent(session.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed }),
        });
        void onReloadSessions();
      } catch {
        // Best-effort refresh handles recovery.
      }
    },
    [onReloadSessions],
  );

  const onDeleteSession = useCallback(
    async (sessionId: string) => {
      try {
        const res = await fetch("/api/sessions/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: [sessionId] }),
        });
        if (res.ok) {
          onSessionDeleted?.(sessionId);
          void onReloadSessions();
        }
      } catch {
        // Leave row intact if deletion failed.
      }
    },
    [onReloadSessions, onSessionDeleted],
  );

  const slotProps = useMemo(
    () => ({
      listMode,
      archivedSessionIds,
      onRenameSession,
      onArchiveSession,
      onDeleteSession,
    }),
    [archivedSessionIds, listMode, onArchiveSession, onDeleteSession, onRenameSession],
  );

  return {
    sidebarSessions,
    treeCurrentProject,
    adaptRows,
    filterProjects,
    displayProject,
    slotProps,
  };
}
