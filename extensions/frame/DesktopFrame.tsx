"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopTempChats } from "@/extensions/hooks/useDesktopTempChats";
import {
  DesktopAppBridgeRegistrarContext,
  DesktopSidebarSnapshotRegistrarContext,
  DesktopTempChatCwdsContext,
  DesktopWorkspaceContext,
  type DesktopAppBridge,
  type DesktopSidebarSnapshot,
  type DesktopWorkspaceState,
} from "@/extensions/lib/app-bridge";
import { useDesktopHost } from "@/extensions/lib/desktop-bridge";
import type { TaskActivity } from "@/extensions/lib/task-groups";
import { WindowControls } from "@/extensions/frame/WindowControls";
import { FileLinkMenu } from "@/extensions/inline/DesktopFileActions";
import { emptySessionUiState } from "@/lib/session-ui-state-shared";
import type { SessionInfo } from "@/lib/types";

const EMPTY_ACTIVITY: TaskActivity = {
  runningSessionIds: new Set(),
  awaitingInputSessionIds: new Set(),
  subagentsActiveSessionIds: new Set(),
};
const EMPTY_UI_STATE = emptySessionUiState();

/**
 * Invisible desktop workspace provider wrapping pi-web's AppShell.
 * Keeps pi-web's native single-sidebar layout intact while coordinating Tasks,
 * Quick Chats, frameless WindowControls, and file context menus.
 */
export function DesktopFrame({ children }: { children: ReactNode }) {
  const { td } = useDesktopI18n();
  const host = useDesktopHost();
  const [bridge, setBridge] = useState<DesktopAppBridge | null>(null);
  const [sidebarSnapshot, setSidebarSnapshot] = useState<DesktopSidebarSnapshot | null>(null);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [projectsCollapsed, setProjectsCollapsed] = useState(false);
  const [startingChat, setStartingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  const sessions = useMemo(() => bridge?.sessions ?? [], [bridge]);
  const selectedSessionId = bridge?.selectedSessionId ?? null;
  const activeCwd = bridge?.activeCwd ?? null;
  const activity = sidebarSnapshot?.activity ?? EMPTY_ACTIVITY;
  const uiState = sidebarSnapshot?.uiState ?? EMPTY_UI_STATE;
  const {
    cwds: tempChatCwds,
    claim: claimTempChat,
    updateRoot: onTempChatRootChanged,
  } = useDesktopTempChats(sessions);

  // Close Tasks overlay automatically whenever user selects another session or starts a new chat in pi-web.
  const prevNavRef = useRef({ selectedSessionId, activeCwd });
  useEffect(() => {
    const prev = prevNavRef.current;
    if (tasksOpen && (prev.selectedSessionId !== selectedSessionId || prev.activeCwd !== activeCwd)) {
      setTasksOpen(false);
    }
    prevNavRef.current = { selectedSessionId, activeCwd };
  }, [activeCwd, selectedSessionId, tasksOpen]);

  useEffect(() => {
    if (!host) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void host.checkForUpdate().then((info) => {
        if (active && info?.available && info.version) setUpdateVersion(info.version);
      }).catch(() => {});
    }, 5000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [host]);

  const startQuickChat = useCallback(() => {
    if (!bridge || startingChat) return;
    setStartingChat(true);
    setChatError(null);
    setTasksOpen(false);
    void claimTempChat()
      .then((cwd) => {
        bridge.newSessionInCwd(cwd);
      })
      .catch((error: unknown) => {
        setChatError(error instanceof Error ? error.message : td("chats.folderError"));
      })
      .finally(() => {
        setStartingChat(false);
      });
  }, [bridge, claimTempChat, startingChat, td]);

  const openSession = useCallback(
    (session: SessionInfo) => {
      setTasksOpen(false);
      bridge?.selectSession(session);
    },
    [bridge],
  );

  const installUpdate = useCallback(() => {
    if (!host || updating) return;
    setUpdating(true);
    void host.installUpdate().catch(() => setUpdating(false));
  }, [host, updating]);

  const workspace = useMemo<DesktopWorkspaceState>(
    () => ({
      sessions,
      selectedSessionId,
      tasksOpen,
      tempChatCwds,
      activity,
      uiState,
      startingChat,
      chatError,
      projectsCollapsed,
      updateVersion,
      updating,
      setTasksOpen,
      setProjectsCollapsed,
      startQuickChat,
      onTempChatRootChanged,
      openSession,
      installUpdate,
    }),
    [
      activity,
      chatError,
      installUpdate,
      onTempChatRootChanged,
      openSession,
      projectsCollapsed,
      selectedSessionId,
      sessions,
      startQuickChat,
      startingChat,
      tasksOpen,
      tempChatCwds,
      uiState,
      updateVersion,
      updating,
    ],
  );

  useEffect(() => {
    const root = document.documentElement;
    if (projectsCollapsed) root.dataset.desktopProjectsCollapsed = "1";
    else delete root.dataset.desktopProjectsCollapsed;
    if (tasksOpen) root.dataset.desktopTasksOpen = "1";
    else delete root.dataset.desktopTasksOpen;
    return () => {
      delete root.dataset.desktopProjectsCollapsed;
      delete root.dataset.desktopTasksOpen;
    };
  }, [projectsCollapsed, tasksOpen]);

  return (
    <DesktopAppBridgeRegistrarContext.Provider value={setBridge}>
      <DesktopSidebarSnapshotRegistrarContext.Provider value={setSidebarSnapshot}>
        <DesktopTempChatCwdsContext.Provider value={tempChatCwds}>
          <DesktopWorkspaceContext.Provider value={workspace}>
            {children}
            <WindowControls />
            <FileLinkMenu />
          </DesktopWorkspaceContext.Provider>
        </DesktopTempChatCwdsContext.Provider>
      </DesktopSidebarSnapshotRegistrarContext.Provider>
    </DesktopAppBridgeRegistrarContext.Provider>
  );
}
