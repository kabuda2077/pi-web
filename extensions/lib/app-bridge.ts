"use client";

import { createContext, useContext, useEffect } from "react";
import type { TaskActivity } from "@/extensions/lib/task-groups";
import type { SessionInfo } from "@/lib/types";

export interface DesktopAppBridge {
  sessions: readonly SessionInfo[];
  selectedSessionId: string | null;
  activeCwd: string | null;
  selectSession: (session: SessionInfo) => void;
  newSessionInCwd: (cwd: string) => void;
  openSettings: () => void;
  refreshSessions: () => void;
}

export interface DesktopWorkspaceState {
  sessions: readonly SessionInfo[];
  selectedSessionId: string | null;
  tasksOpen: boolean;
  tempChatCwds: readonly string[];
  pinnedProjects: readonly string[];
  activity: TaskActivity;
  startingChat: boolean;
  chatError: string | null;
  projectsCollapsed: boolean;
  updateVersion: string | null;
  updating: boolean;
  setTasksOpen: (open: boolean) => void;
  setProjectsCollapsed: (collapsed: boolean) => void;
  startQuickChat: () => void;
  openAddProjectPicker: () => void;
  openPinnedProject: (projectPath: string) => void;
  removePinnedProject: (projectPath: string) => void;
  openSession: (session: SessionInfo) => void;
  installUpdate: () => void;
}

type BridgeRegistrar = (bridge: DesktopAppBridge | null) => void;

export const DesktopAppBridgeRegistrarContext = createContext<BridgeRegistrar | null>(null);
export const DesktopTempChatCwdsContext = createContext<readonly string[]>([]);
export const DesktopWorkspaceContext = createContext<DesktopWorkspaceState | null>(null);

export function useDesktopTempChatCwds(): readonly string[] {
  return useContext(DesktopTempChatCwdsContext);
}

export function useDesktopWorkspace(): DesktopWorkspaceState | null {
  return useContext(DesktopWorkspaceContext);
}

/**
 * Called once inside AppShell to connect pi-web's live session navigation and
 * settings controls to DesktopFrame without modifying SessionTree.
 */
export function useRegisterDesktopAppBridge(bridge: DesktopAppBridge): void {
  const register = useContext(DesktopAppBridgeRegistrarContext);
  useEffect(() => {
    if (!register) return;
    register(bridge);
  }, [register, bridge]);

  useEffect(() => {
    if (!register) return;
    return () => register(null);
  }, [register]);
}
