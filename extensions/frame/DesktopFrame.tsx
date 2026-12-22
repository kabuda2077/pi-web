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
  type DesktopUpdateState,
  type DesktopWorkspaceState,
} from "@/extensions/lib/app-bridge";
import { useDesktopHost } from "@/extensions/lib/desktop-bridge";
import type { TaskActivity } from "@/extensions/lib/task-groups";
import {
  clearUpdateSnooze,
  isUpdateSnoozed,
  normalizeVersion,
  snoozeUpdateVersion,
} from "@/extensions/lib/update-snooze";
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
  const [update, setUpdate] = useState<DesktopUpdateState>(() => ({
    appVersion: host?.appVersion ? normalizeVersion(host.appVersion) : null,
    phase: "idle",
    version: null,
    downloaded: 0,
    total: null,
    error: null,
    snoozed: false,
    snoozeToast: false,
  }));
  const snoozeTimerRef = useRef<number | null>(null);
  const updateBusyRef = useRef(false);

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
    const appVersion = host?.appVersion ? normalizeVersion(host.appVersion) : null;
    if (!appVersion) return;
    setUpdate((prev) => (prev.appVersion === appVersion ? prev : { ...prev, appVersion }));
  }, [host]);

  useEffect(() => {
    if (!host?.onUpdateProgress) return;
    return host.onUpdateProgress((progress) => {
      const nextVersion = progress.version ? normalizeVersion(progress.version) : null;
      setUpdate((prev) => ({
        ...prev,
        phase: progress.phase,
        version: nextVersion ?? prev.version,
        downloaded: progress.downloaded,
        total: progress.total,
        error: null,
      }));
    });
  }, [host]);

  useEffect(() => {
    if (!host) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (updateBusyRef.current) return;
      void host.checkForUpdate().then((info) => {
        if (!active || updateBusyRef.current) return;
        const currentVer = info.currentVersion ? normalizeVersion(info.currentVersion) : null;
        if (info.available && info.version) {
          const nextVer = normalizeVersion(info.version);
          setUpdate((prev) => ({
            ...prev,
            appVersion: currentVer ?? prev.appVersion,
            phase: "available",
            version: nextVer,
            error: null,
            snoozed: isUpdateSnoozed(nextVer),
            snoozeToast: false,
          }));
        } else {
          setUpdate((prev) => ({
            ...prev,
            appVersion: currentVer ?? prev.appVersion,
            phase: prev.phase === "idle" ? "uptodate" : prev.phase,
          }));
        }
      }).catch(() => {});
    }, 5000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [host]);

  useEffect(() => () => {
    if (snoozeTimerRef.current !== null) {
      window.clearTimeout(snoozeTimerRef.current);
      snoozeTimerRef.current = null;
    }
  }, []);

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

  const checkForUpdate = useCallback(() => {
    if (!host || updateBusyRef.current) return;
    updateBusyRef.current = true;
    setUpdate((prev) => ({ ...prev, phase: "checking", error: null }));
    void host.checkForUpdate()
      .then((info) => {
        const currentVer = info.currentVersion ? normalizeVersion(info.currentVersion) : null;
        if (info.available && info.version) {
          const nextVer = normalizeVersion(info.version);
          setUpdate((prev) => ({
            ...prev,
            appVersion: currentVer ?? prev.appVersion,
            phase: "available",
            version: nextVer,
            error: null,
            snoozed: isUpdateSnoozed(nextVer),
            snoozeToast: false,
          }));
        } else {
          setUpdate((prev) => ({
            ...prev,
            appVersion: currentVer ?? prev.appVersion,
            phase: "uptodate",
            version: null,
            error: null,
            snoozed: false,
            snoozeToast: false,
          }));
        }
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause);
        setUpdate((prev) => ({
          ...prev,
          phase: "error",
          error: message,
        }));
      })
      .finally(() => {
        updateBusyRef.current = false;
      });
  }, [host]);

  const installUpdate = useCallback(() => {
    if (!host || updateBusyRef.current) return;
    if (snoozeTimerRef.current !== null) {
      window.clearTimeout(snoozeTimerRef.current);
      snoozeTimerRef.current = null;
    }
    clearUpdateSnooze();
    updateBusyRef.current = true;
    setUpdate((prev) => ({
      ...prev,
      phase: "downloading",
      downloaded: 0,
      total: null,
      error: null,
      snoozed: false,
      snoozeToast: false,
    }));
    void host.installUpdate()
      .then((proceeded) => {
        if (proceeded === false) {
          setUpdate((prev) => ({
            ...prev,
            phase: prev.version ? "available" : "idle",
            downloaded: 0,
            total: null,
            error: null,
          }));
        }
      })
      .catch((cause: unknown) => {
        const message = cause instanceof Error ? cause.message : String(cause);
        setUpdate((prev) => ({
          ...prev,
          phase: "error",
          error: message,
        }));
      })
      .finally(() => {
        updateBusyRef.current = false;
      });
  }, [host]);

  const snoozeUpdate = useCallback(() => {
    if (snoozeTimerRef.current !== null) {
      window.clearTimeout(snoozeTimerRef.current);
      snoozeTimerRef.current = null;
    }
    setUpdate((prev) => {
      if (prev.version) {
        snoozeUpdateVersion(prev.version);
      }
      const showToast = Boolean(prev.version && prev.phase === "available");
      return {
        ...prev,
        snoozed: true,
        snoozeToast: showToast,
      };
    });
    snoozeTimerRef.current = window.setTimeout(() => {
      snoozeTimerRef.current = null;
      setUpdate((prev) => (prev.snoozeToast ? { ...prev, snoozeToast: false } : prev));
    }, 3200);
  }, []);

  const undoSnoozeUpdate = useCallback(() => {
    if (snoozeTimerRef.current !== null) {
      window.clearTimeout(snoozeTimerRef.current);
      snoozeTimerRef.current = null;
    }
    clearUpdateSnooze();
    setUpdate((prev) => ({
      ...prev,
      snoozed: false,
      snoozeToast: false,
    }));
  }, []);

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
      update,
      setTasksOpen,
      setProjectsCollapsed,
      startQuickChat,
      onTempChatRootChanged,
      openSession,
      checkForUpdate,
      installUpdate,
      snoozeUpdate,
      undoSnoozeUpdate,
    }),
    [
      activity,
      chatError,
      checkForUpdate,
      installUpdate,
      onTempChatRootChanged,
      openSession,
      projectsCollapsed,
      selectedSessionId,
      sessions,
      snoozeUpdate,
      startQuickChat,
      startingChat,
      tasksOpen,
      tempChatCwds,
      uiState,
      undoSnoozeUpdate,
      update,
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
