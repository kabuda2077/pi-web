"use client";

import { createContext, useContext, useEffect } from "react";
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

type BridgeRegistrar = (bridge: DesktopAppBridge | null) => void;

export const DesktopAppBridgeRegistrarContext = createContext<BridgeRegistrar | null>(null);

/**
 * Called once inside AppShell to connect pi-web's live session navigation and
 * settings controls to the outer DesktopFrame without modifying SessionSidebar.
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
