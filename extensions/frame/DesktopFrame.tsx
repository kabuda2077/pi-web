"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DirectoryPicker } from "@/components/DirectoryPicker";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopTempChats } from "@/extensions/hooks/useDesktopTempChats";
import { useTaskActivity } from "@/extensions/hooks/useTaskActivity";
import {
  DesktopAppBridgeRegistrarContext,
  DesktopTempChatCwdsContext,
  DesktopWorkspaceContext,
  type DesktopAppBridge,
  type DesktopWorkspaceState,
} from "@/extensions/lib/app-bridge";
import { useDesktopHost } from "@/extensions/lib/desktop-bridge";
import { WindowControls } from "@/extensions/frame/WindowControls";
import { FileLinkMenu } from "@/extensions/inline/DesktopFileActions";
import type { SessionInfo } from "@/lib/types";

/**
 * Invisible desktop workspace provider wrapping pi-web's AppShell.
 * Keeps pi-web's native single-sidebar layout intact while coordinating Tasks,
 * Quick Chats, Pinned Projects, frameless WindowControls, and file context menus.
 */
export function DesktopFrame({ children }: { children: ReactNode }) {
  const { td } = useDesktopI18n();
  const host = useDesktopHost();
  const [bridge, setBridge] = useState<DesktopAppBridge | null>(null);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [projectsCollapsed, setProjectsCollapsed] = useState(false);
  const [startingChat, setStartingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const [pinnedProjects, setPinnedProjects] = useState<string[]>([]);
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

  const sessions = useMemo(() => bridge?.sessions ?? [], [bridge]);
  const selectedSessionId = bridge?.selectedSessionId ?? null;
  const activeCwd = bridge?.activeCwd ?? null;
  const activity = useTaskActivity();
  const { cwds: tempChatCwds, prepare: prepareTempChat } = useDesktopTempChats(sessions);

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
    void fetch("/api/desktop/projects", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) return;
        const data = (await r.json()) as { projects?: string[] };
        if (Array.isArray(data.projects)) setPinnedProjects(data.projects);
      })
      .catch(() => {});
  }, []);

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
    void prepareTempChat()
      .then((cwd) => {
        bridge.newSessionInCwd(cwd);
      })
      .catch((error: unknown) => {
        setChatError(error instanceof Error ? error.message : td("chats.folderError"));
      })
      .finally(() => {
        setStartingChat(false);
      });
  }, [bridge, prepareTempChat, startingChat, td]);

  const openSession = useCallback(
    (session: SessionInfo) => {
      setTasksOpen(false);
      bridge?.selectSession(session);
    },
    [bridge],
  );

  const openAddProjectPicker = useCallback(() => {
    setPickerError("");
    setPickerOpen(true);
  }, []);

  const handleAddProject = useCallback(
    async (selectedPath: string) => {
      if (!bridge) return;
      setPickerBusy(true);
      setPickerError("");
      try {
        const res = await fetch("/api/desktop/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: selectedPath }),
        });
        const data = (await res.json()) as { path?: string; projects?: string[]; error?: string };
        if (!res.ok || !data.path) throw new Error(data.error || `HTTP ${res.status}`);
        if (Array.isArray(data.projects)) setPinnedProjects(data.projects);
        setPickerOpen(false);
        setProjectsCollapsed(false);
        setTasksOpen(false);
        bridge.newSessionInCwd(data.path);
      } catch (error) {
        setPickerError(error instanceof Error ? error.message : String(error));
      } finally {
        setPickerBusy(false);
      }
    },
    [bridge],
  );

  const openPinnedProject = useCallback(
    (projectPath: string) => {
      setTasksOpen(false);
      void fetch("/api/cwd/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cwd: projectPath }),
      }).finally(() => {
        bridge?.newSessionInCwd(projectPath);
      });
    },
    [bridge],
  );

  const removePinnedProject = useCallback((projectPath: string) => {
    void fetch("/api/desktop/projects", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: projectPath }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { projects?: string[] };
        if (Array.isArray(data.projects)) setPinnedProjects(data.projects);
      })
      .catch(() => {});
  }, []);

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
      pinnedProjects,
      activity,
      startingChat,
      chatError,
      projectsCollapsed,
      updateVersion,
      updating,
      setTasksOpen,
      setProjectsCollapsed,
      startQuickChat,
      openAddProjectPicker,
      openPinnedProject,
      removePinnedProject,
      openSession,
      installUpdate,
    }),
    [
      activity,
      chatError,
      installUpdate,
      openAddProjectPicker,
      openPinnedProject,
      openSession,
      pinnedProjects,
      projectsCollapsed,
      removePinnedProject,
      selectedSessionId,
      sessions,
      startQuickChat,
      startingChat,
      tasksOpen,
      tempChatCwds,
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
      <DesktopTempChatCwdsContext.Provider value={tempChatCwds}>
        <DesktopWorkspaceContext.Provider value={workspace}>
          {children}
          <WindowControls />
          <FileLinkMenu />
          {pickerOpen && (
            <DirectoryPicker
              busy={pickerBusy}
              error={pickerError}
              onCancel={() => setPickerOpen(false)}
              onSelect={(selectedPath) => void handleAddProject(selectedPath)}
            />
          )}
        </DesktopWorkspaceContext.Provider>
      </DesktopTempChatCwdsContext.Provider>
    </DesktopAppBridgeRegistrarContext.Provider>
  );
}
