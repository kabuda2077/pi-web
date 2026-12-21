"use client";

import { createContext, useContext, useEffect } from "react";
import type { TaskActivity } from "@/extensions/lib/task-groups";
import type { SessionUiState } from "@/lib/session-ui-state-shared";
import type { SessionInfo } from "@/lib/types";

export interface DesktopAppBridge {
  sessions: readonly SessionInfo[];
  selectedSessionId: string | null;
  activeCwd: string | null;
  selectSession: (session: SessionInfo) => void;
  newSessionInCwd: (cwd: string) => void;
}

export interface DesktopSidebarSnapshot {
  activity: TaskActivity;
  uiState: SessionUiState;
}

export type DesktopUpdatePhase =
  | "idle"
  | "checking"
  | "uptodate"
  | "available"
  | "downloading"
  | "installing"
  | "error";

export interface DesktopUpdateState {
  appVersion: string | null;
  phase: DesktopUpdatePhase;
  version: string | null;
  downloaded: number;
  total: number | null;
  error: string | null;
  snoozed: boolean;
  snoozeToast: boolean;
}

export interface DesktopWorkspaceState {
  sessions: readonly SessionInfo[];
  selectedSessionId: string | null;
  tasksOpen: boolean;
  tempChatCwds: readonly string[];
  activity: TaskActivity;
  uiState: SessionUiState;
  startingChat: boolean;
  chatError: string | null;
  projectsCollapsed: boolean;
  update: DesktopUpdateState;
  setTasksOpen: (open: boolean) => void;
  setProjectsCollapsed: (collapsed: boolean) => void;
  startQuickChat: () => void;
  onTempChatRootChanged: (nextRoot: string) => void;
  openSession: (session: SessionInfo) => void;
  checkForUpdate: () => void;
  installUpdate: () => void;
  snoozeUpdate: () => void;
  undoSnoozeUpdate: () => void;
}

type BridgeRegistrar = (bridge: DesktopAppBridge | null) => void;
type SidebarSnapshotRegistrar = (snapshot: DesktopSidebarSnapshot | null) => void;

export const DesktopAppBridgeRegistrarContext = createContext<BridgeRegistrar | null>(null);
export const DesktopSidebarSnapshotRegistrarContext = createContext<SidebarSnapshotRegistrar | null>(null);
export const DesktopTempChatCwdsContext = createContext<readonly string[]>([]);
export const DesktopWorkspaceContext = createContext<DesktopWorkspaceState | null>(null);

export function useDesktopTempChatCwds(): readonly string[] {
  return useContext(DesktopTempChatCwdsContext);
}

export function useDesktopWorkspace(): DesktopWorkspaceState | null {
  return useContext(DesktopWorkspaceContext);
}

/**
 * Called once inside AppShell to connect pi-web's live session navigation to
 * DesktopFrame without modifying SessionTree.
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

/**
 * Shares SessionSidebar's single /api/agent/running poll and pi-web UI state
 * (archive flags, project renames) with DesktopFrame and TasksView.
 */
export function usePublishDesktopSidebarSnapshot(snapshot: DesktopSidebarSnapshot): void {
  const register = useContext(DesktopSidebarSnapshotRegistrarContext);
  useEffect(() => {
    if (!register) return;
    register(snapshot);
  }, [register, snapshot]);

  useEffect(() => {
    if (!register) return;
    return () => register(null);
  }, [register]);
}
