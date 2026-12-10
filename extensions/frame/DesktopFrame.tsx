"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { DirectoryPicker } from "@/components/DirectoryPicker";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopTempChats } from "@/extensions/hooks/useDesktopTempChats";
import { useTaskActivity } from "@/extensions/hooks/useTaskActivity";
import {
  DesktopAppBridgeRegistrarContext,
  DesktopTempChatCwdsContext,
  type DesktopAppBridge,
} from "@/extensions/lib/app-bridge";
import { useDesktopHost } from "@/extensions/lib/desktop-bridge";
import { activeTaskCount } from "@/extensions/lib/task-groups";
import { isTempChatCwd, normalizePathKey } from "@/extensions/lib/path-keys";
import { WindowControls } from "@/extensions/frame/WindowControls";
import { FileLinkMenu } from "@/extensions/inline/DesktopFileActions";
import { GeneralChatsView } from "@/extensions/views/GeneralChatsView";
import { TasksView } from "@/extensions/views/TasksView";
import { projectNameOf } from "@/lib/session-tree";
import type { SessionInfo } from "@/lib/types";

type WorkspaceMode = "projects" | "chats" | "tasks";

export function DesktopFrame({ children }: { children: ReactNode }) {
  const { td } = useDesktopI18n();
  const [bridge, setBridge] = useState<DesktopAppBridge | null>(null);
  const [mode, setMode] = useState<WorkspaceMode>("projects");
  const [startingChat, setStartingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [pickerError, setPickerError] = useState("");
  const [pinnedProjects, setPinnedProjects] = useState<string[]>([]);
  const [pinnedMenuOpen, setPinnedMenuOpen] = useState(false);
  const host = useDesktopHost();
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);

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

  const sessions = useMemo(() => bridge?.sessions ?? [], [bridge]);
  const activity = useTaskActivity();
  const taskBadge = useMemo(() => activeTaskCount(activity), [activity]);
  const { cwds: tempChatCwds, prepare: prepareTempChat } = useDesktopTempChats(sessions);

  useEffect(() => {
    void fetch("/api/desktop/projects", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) return;
        const data = (await r.json()) as { projects?: string[] };
        if (Array.isArray(data.projects)) setPinnedProjects(data.projects);
      })
      .catch(() => {});
  }, []);

  // Pinned projects that do not yet appear in pi-web's session list remain reachable.
  const unstartedPinnedProjects = useMemo(() => {
    const known = new Set(
      sessions.map((s) => normalizePathKey(s.projectRoot || s.cwd)),
    );
    return pinnedProjects.filter((p) => !known.has(normalizePathKey(p)));
  }, [pinnedProjects, sessions]);

  const handleNewQuickChat = useCallback(async () => {
    if (!bridge || startingChat) return;
    setStartingChat(true);
    setChatError(null);
    setMode("chats");
    try {
      const cwd = await prepareTempChat();
      bridge.newSessionInCwd(cwd);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : td("chats.folderError"));
    } finally {
      setStartingChat(false);
    }
  }, [bridge, prepareTempChat, startingChat, td]);

  const handleOpenSession = useCallback(
    (session: SessionInfo) => {
      if (!bridge) return;
      bridge.selectSession(session);
      setMode(isTempChatCwd(session.cwd, tempChatCwds) ? "chats" : "projects");
    },
    [bridge, tempChatCwds],
  );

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
        setMode("projects");
        bridge.newSessionInCwd(data.path);
      } catch (error) {
        setPickerError(error instanceof Error ? error.message : String(error));
      } finally {
        setPickerBusy(false);
      }
    },
    [bridge],
  );

  const handleRemovePinned = useCallback(async (projectPath: string) => {
    try {
      const res = await fetch("/api/desktop/projects", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: projectPath }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { projects?: string[] };
      if (Array.isArray(data.projects)) setPinnedProjects(data.projects);
    } catch {
      // Best-effort removal.
    }
  }, []);

  return (
    <DesktopAppBridgeRegistrarContext.Provider value={setBridge}>
    <DesktopTempChatCwdsContext.Provider value={tempChatCwds}>
      <div className={`desktop-frame desktop-mode-${mode}`}>
        <nav className="desktop-rail" aria-label="Workspace navigation">
          <div className="desktop-rail-top" data-desktop-drag="" />

          <div className="desktop-rail-group">
            <button
              type="button"
              className={`desktop-rail-btn${mode === "tasks" ? " is-active" : ""}`}
              aria-current={mode === "tasks" ? "page" : undefined}
              title={td("rail.tasks")}
              aria-label={td("rail.tasks")}
              onClick={() => {
                setPinnedMenuOpen(false);
                setMode("tasks");
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <path d="M8 9h8M8 13h5M8 17h3" />
              </svg>
              {taskBadge > 0 && <span className="desktop-rail-badge">{taskBadge > 99 ? "99+" : taskBadge}</span>}
            </button>

            <button
              type="button"
              className={`desktop-rail-btn${mode === "chats" ? " is-active" : ""}`}
              aria-current={mode === "chats" ? "page" : undefined}
              title={td("rail.chats")}
              aria-label={td("rail.chats")}
              onClick={() => {
                setPinnedMenuOpen(false);
                setMode("chats");
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
            </button>

            <button
              type="button"
              className={`desktop-rail-btn${mode === "projects" ? " is-active" : ""}`}
              aria-current={mode === "projects" ? "page" : undefined}
              title={td("rail.projects")}
              aria-label={td("rail.projects")}
              onClick={() => {
                if (mode === "projects" && unstartedPinnedProjects.length > 0) {
                  setPinnedMenuOpen((v) => !v);
                } else {
                  setPinnedMenuOpen(false);
                  setMode("projects");
                }
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              </svg>
              {unstartedPinnedProjects.length > 0 && (
                <span className="desktop-rail-dot" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="desktop-rail-sep" role="separator" />

          <div className="desktop-rail-group">
            <button
              type="button"
              className="desktop-rail-btn"
              disabled={!bridge || startingChat}
              title={td("rail.newChat")}
              aria-label={td("rail.newChat")}
              onClick={() => void handleNewQuickChat()}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>

            <button
              type="button"
              className="desktop-rail-btn"
              disabled={!bridge}
              title={td("rail.addProject")}
              aria-label={td("rail.addProject")}
              onClick={() => {
                setPinnedMenuOpen(false);
                setPickerError("");
                setPickerOpen(true);
              }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <path d="M12 10v6M9 13h6" />
              </svg>
            </button>
          </div>

          <div className="desktop-rail-spacer" data-desktop-drag="" />

          <div className="desktop-rail-group desktop-rail-bottom">
            {host && updateVersion && (
              <button
                type="button"
                className="desktop-rail-btn desktop-rail-update"
                disabled={updating}
                title={updating ? td("rail.updating") : td("rail.updateAvailable", { version: updateVersion })}
                aria-label={updating ? td("rail.updating") : td("rail.updateAvailable", { version: updateVersion })}
                onClick={() => {
                  if (updating) return;
                  setUpdating(true);
                  void host.installUpdate().catch(() => setUpdating(false));
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 19V5M5 12l7-7 7 7" />
                </svg>
              </button>
            )}
            <button
              type="button"
              className="desktop-rail-btn"
              disabled={!bridge}
              title={td("rail.settings")}
              aria-label={td("rail.settings")}
              onClick={() => bridge?.openSettings()}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
          </div>
        </nav>

        {pinnedMenuOpen && unstartedPinnedProjects.length > 0 && (
          <div className="desktop-pinned-popover" role="region" aria-label={td("rail.pinnedProjects")}>
            <div className="desktop-pinned-header">{td("rail.pinnedProjects")}</div>
            <ul className="desktop-pinned-list">
              {unstartedPinnedProjects.map((projectPath) => (
                <li key={projectPath} className="desktop-pinned-item">
                  <button
                    type="button"
                    className="desktop-pinned-open"
                    title={projectPath}
                    onClick={() => {
                      setPinnedMenuOpen(false);
                      setMode("projects");
                      void fetch("/api/cwd/validate", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ cwd: projectPath }),
                      }).finally(() => {
                        bridge?.newSessionInCwd(projectPath);
                      });
                    }}
                  >
                    <span>{projectNameOf(projectPath) || projectPath}</span>
                    <small>{projectPath}</small>
                  </button>
                  <button
                    type="button"
                    className="desktop-pinned-remove"
                    title={td("rail.removePinned")}
                    aria-label={td("rail.removePinned")}
                    onClick={() => void handleRemovePinned(projectPath)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="desktop-stage">
          {mode === "chats" && (
            <GeneralChatsView
              sessions={sessions}
              tempChatCwds={tempChatCwds}
              selectedSessionId={bridge?.selectedSessionId ?? null}
              activity={activity}
              starting={startingChat}
              error={chatError}
              onNewChat={() => void handleNewQuickChat()}
              onSelectSession={handleOpenSession}
            />
          )}

          <div className="desktop-upstream-host">{children}</div>

          {mode === "tasks" && (
            <TasksView
              sessions={sessions}
              activity={activity}
              tempChatCwds={tempChatCwds}
              onOpenSession={handleOpenSession}
            />
          )}
        </div>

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
      </div>
    </DesktopTempChatCwdsContext.Provider>
    </DesktopAppBridgeRegistrarContext.Provider>
  );
}
