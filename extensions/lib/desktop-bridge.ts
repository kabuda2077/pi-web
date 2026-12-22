"use client";

import { useSyncExternalStore } from "react";

export type WindowAction = "minimize" | "toggle-maximize" | "toggle-fullscreen" | "close";

export interface DesktopWindowState {
  maximized: boolean;
  fullscreen: boolean;
}

export interface DesktopUpdateInfo {
  available: boolean;
  currentVersion?: string;
  version: string | null;
  body: string | null;
}

export interface DesktopUpdateProgress {
  phase: "downloading" | "installing";
  version: string;
  downloaded: number;
  total: number | null;
}

export interface PiDesktopHost {
  readonly version: number;
  readonly appVersion?: string;
  revealFile(filePath: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  focusWindow(): Promise<void>;
  windowAction(action: WindowAction): Promise<void>;
  startDragging(): Promise<void>;
  getWindowState(): Promise<DesktopWindowState | null>;
  onWindowState(callback: (state: DesktopWindowState) => void): () => void;
  checkForUpdate(): Promise<DesktopUpdateInfo>;
  installUpdate(): Promise<boolean | void>;
  onUpdateProgress?(callback: (progress: DesktopUpdateProgress) => void): () => void;
}

declare global {
  interface Window {
    __PI_DESKTOP__?: PiDesktopHost;
  }
}

const subscribeNoop = () => () => {};
const getServerHost = () => null;

export function getDesktopHost(): PiDesktopHost | null {
  if (typeof window === "undefined") return null;
  return window.__PI_DESKTOP__ ?? null;
}

export function useDesktopHost(): PiDesktopHost | null {
  return useSyncExternalStore(subscribeNoop, getDesktopHost, getServerHost);
}
