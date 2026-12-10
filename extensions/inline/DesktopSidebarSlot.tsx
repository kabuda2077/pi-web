"use client";

import { useMemo, useState } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopWorkspace } from "@/extensions/lib/app-bridge";
import { isTempChatCwd, normalizePathKey } from "@/extensions/lib/path-keys";
import { activeTaskCount } from "@/extensions/lib/task-groups";
import { formatShortRelativeTime } from "@/lib/i18n/format";
import { projectNameOf, type SidebarListMode } from "@/lib/session-tree";
import type { SessionInfo } from "@/lib/types";

const INITIAL_CHATS_VISIBLE = 5;

/**
 * Tasks toggle button placed inside pi-web's 36px sidebar header bar
 * alongside Search and Sort-by-date.
 */
export function DesktopTasksHeaderButton() {
  const workspace = useDesktopWorkspace();
  const { td } = useDesktopI18n();
  if (!workspace) return null;

  const taskCount = activeTaskCount(workspace.activity);
  const label = taskCount > 0 ? `${td("rail.tasks")} (${taskCount})` : td("rail.tasks");

  return (
    <button
      type="button"
      className={`sidebar-search-toggle sidebar-list-mode-toggle desktop-tasks-header-btn${workspace.tasksOpen ? " is-active" : ""}`}
      aria-pressed={workspace.tasksOpen}
      aria-label={label}
      title={label}
      onClick={() => workspace.setTasksOpen(!workspace.tasksOpen)}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m3.5 7 2 2 4-4" />
        <path d="M13 7h7.5" />
        <path d="m3.5 17 2 2 4-4" />
        <path d="M13 17h7.5" />
      </svg>
      {taskCount > 0 && (
        <span className="desktop-tasks-header-badge" aria-hidden="true">
          {taskCount > 99 ? "99+" : taskCount}
        </span>
      )}
    </button>
  );
}

/**
 * Flat 2-level sidebar sections placed directly above pi-web's SessionTree:
 *   - Quick Chat (quiet muted section label + "+" button + flat 1-level rows)
 *   - Projects (quiet muted section label + "+" button + inline unstarted pinned projects)
 *
 * Aligns strictly to pi-web's native 2-axis sidebar grid (11px label/chevron, 26px text)
 * while leaving SessionTree and lib/session-tree.ts completely untouched.
 */
export function DesktopSidebarSlot({
  listMode = "projects",
  archivedSessionIds,
  projectCount = 0,
  onRenameSession,
  onArchiveSession,
  onDeleteSession,
}: {
  listMode?: SidebarListMode;
  archivedSessionIds?: ReadonlySet<string>;
  projectCount?: number;
  onRenameSession?: (session: SessionInfo, nextName: string) => Promise<void>;
  onArchiveSession?: (sessionId: string) => void;
  onDeleteSession?: (sessionId: string) => Promise<void>;
}) {
  const workspace = useDesktopWorkspace();
  const { locale, td } = useDesktopI18n();
  const [chatsCollapsed, setChatsCollapsed] = useState(false);
  const [showAllChats, setShowAllChats] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const generalChats = useMemo(() => {
    if (!workspace) return [];
    return workspace.sessions
      .filter((s) => isTempChatCwd(s.cwd, workspace.tempChatCwds) && !archivedSessionIds?.has(s.id))
      .sort((a, b) => (Date.parse(b.modified) || 0) - (Date.parse(a.modified) || 0));
  }, [archivedSessionIds, workspace]);

  const unstartedPinnedProjects = useMemo(() => {
    if (!workspace) return [];
    const known = new Set(
      workspace.sessions.map((s) => normalizePathKey(s.projectRoot || s.cwd)),
    );
    return workspace.pinnedProjects.filter((p) => !known.has(normalizePathKey(p)));
  }, [workspace]);

  if (!workspace) return null;

  // In chronological ("recent") mode, pi-web renders one unified timeline across
  // all chats and projects, so only surface the update banner if available.
  if (listMode === "recent") {
    if (!workspace.updateVersion) return null;
    return (
      <div className="desktop-sidebar-sections">
        <button
          type="button"
          className="desktop-sidebar-update-pill"
          disabled={workspace.updating}
          onClick={workspace.installUpdate}
        >
          <span>
            {workspace.updating
              ? td("rail.updating")
              : td("rail.updateAvailable", { version: workspace.updateVersion })}
          </span>
        </button>
      </div>
    );
  }

  const visibleChats = showAllChats
    ? generalChats
    : generalChats.slice(0, INITIAL_CHATS_VISIBLE);
  const hiddenChatsCount = Math.max(0, generalChats.length - visibleChats.length);
  const totalProjectCount = projectCount + unstartedPinnedProjects.length;

  return (
    <div className="desktop-sidebar-sections">
      {workspace.updateVersion && (
        <button
          type="button"
          className="desktop-sidebar-update-pill"
          disabled={workspace.updating}
          onClick={workspace.installUpdate}
        >
          <span>
            {workspace.updating
              ? td("rail.updating")
              : td("rail.updateAvailable", { version: workspace.updateVersion })}
          </span>
        </button>
      )}

      {/* 1. General / Quick Chat */}
      <div className="desktop-sb-section">
        <div className="desktop-sb-section-head">
          <button
            type="button"
            className="desktop-sb-section-toggle"
            aria-expanded={!chatsCollapsed}
            onClick={() => setChatsCollapsed((v) => !v)}
          >
            <span className="desktop-sb-section-label">{td("rail.chats")}</span>
            {generalChats.length > 0 && (
              <span className="desktop-sb-dim-count">{generalChats.length}</span>
            )}
          </button>
          <button
            type="button"
            className="desktop-sb-add"
            disabled={workspace.startingChat}
            title={td("rail.newChat")}
            aria-label={td("rail.newChat")}
            onClick={workspace.startQuickChat}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>

        {workspace.chatError && (
          <p role="alert" className="desktop-sb-error">
            {workspace.chatError}
          </p>
        )}

        {!chatsCollapsed && generalChats.length > 0 && (
          <div className="desktop-sb-chat-list-wrap">
            <ul className="desktop-sb-chat-list">
              {visibleChats.map((session) => {
                const title =
                  session.name?.trim() || session.firstMessage.trim() || td("tasks.untitled");
                const selected = !workspace.tasksOpen && session.id === workspace.selectedSessionId;
                const waiting = workspace.activity.awaitingInputSessionIds.has(session.id);
                const running =
                  workspace.activity.runningSessionIds.has(session.id)
                  || workspace.activity.subagentsActiveSessionIds.has(session.id);
                const state = waiting ? "waiting" : running ? "running" : undefined;
                const time = Number.isFinite(Date.parse(session.modified))
                  ? formatShortRelativeTime(session.modified, locale)
                  : "";
                const canMutate = !session.transient && !running;
                if (renamingId === session.id) {
                  const commit = () => {
                    const value = renameDraft;
                    setRenamingId(null);
                    if (value !== title) void onRenameSession?.(session, value);
                  };
                  return (
                    <li key={session.id} className="desktop-sb-chat-item is-renaming">
                      <input
                        type="text"
                        className="desktop-sb-chat-rename"
                        value={renameDraft}
                        aria-label={td("chats.rename")}
                        autoFocus
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={commit}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commit();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setRenamingId(null);
                          }
                        }}
                      />
                    </li>
                  );
                }
                if (confirmDeleteId === session.id) {
                  return (
                    <li key={session.id} className="desktop-sb-chat-item is-confirming">
                      <span className="desktop-sb-chat-title" title={title}>
                        {title}
                      </span>
                      <button
                        type="button"
                        className="desktop-sb-chat-confirm-btn is-danger"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeleteSession?.(session.id);
                        }}
                      >
                        {td("chats.confirmDelete")}
                      </button>
                      <button
                        type="button"
                        className="desktop-sb-chat-confirm-btn"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        {td("chats.cancel")}
                      </button>
                    </li>
                  );
                }
                return (
                  <li key={session.id} className={`desktop-sb-chat-item${selected ? " is-selected" : ""}`}>
                    <button
                      type="button"
                      className="desktop-sb-chat-row"
                      aria-current={selected ? "page" : undefined}
                      onClick={() => workspace.openSession(session)}
                    >
                      {state && <span className="desktop-tasks-dot" data-state={state} aria-hidden="true" />}
                      <span className="desktop-sb-chat-title" title={title}>
                        {title}
                      </span>
                      {time && <span className="desktop-sb-chat-time">{time}</span>}
                    </button>
                    {canMutate && (onRenameSession || onArchiveSession || onDeleteSession) && (
                      <span className="desktop-sb-chat-actions">
                        {onRenameSession && (
                          <button
                            type="button"
                            className="desktop-sb-chat-action"
                            title={td("chats.rename")}
                            aria-label={td("chats.rename")}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(null);
                              setRenameDraft(session.name?.trim() || title);
                              setRenamingId(session.id);
                            }}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                          </button>
                        )}
                        {onArchiveSession && (
                          <button
                            type="button"
                            className="desktop-sb-chat-action"
                            title={td("chats.archive")}
                            aria-label={td("chats.archive")}
                            onClick={(e) => {
                              e.stopPropagation();
                              onArchiveSession(session.id);
                            }}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <rect x="2" y="4" width="20" height="5" rx="1" />
                              <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" />
                              <path d="M10 13h4" />
                            </svg>
                          </button>
                        )}
                        {onDeleteSession && (
                          <button
                            type="button"
                            className="desktop-sb-chat-action is-danger"
                            title={td("chats.delete")}
                            aria-label={td("chats.delete")}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (e.shiftKey) void onDeleteSession(session.id);
                              else {
                                setRenamingId(null);
                                setConfirmDeleteId(session.id);
                              }
                            }}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M3 6h18" />
                              <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                            </svg>
                          </button>
                        )}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {hiddenChatsCount > 0 && (
              <button
                type="button"
                className="desktop-sb-more"
                onClick={() => setShowAllChats(true)}
              >
                {td("chats.showMore", { count: hiddenChatsCount })}
              </button>
            )}
            {showAllChats && generalChats.length > INITIAL_CHATS_VISIBLE && (
              <button
                type="button"
                className="desktop-sb-more"
                onClick={() => setShowAllChats(false)}
              >
                {td("chats.showLess")}
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2. Projects section label + inline unstarted pinned projects */}
      <div className="desktop-sb-section desktop-sb-projects-section">
        <div className="desktop-sb-section-head">
          <button
            type="button"
            className="desktop-sb-section-toggle"
            aria-expanded={!workspace.projectsCollapsed}
            onClick={() => workspace.setProjectsCollapsed(!workspace.projectsCollapsed)}
          >
            <span className="desktop-sb-section-label">{td("rail.projects")}</span>
            {totalProjectCount > 0 && (
              <span className="desktop-sb-dim-count">{totalProjectCount}</span>
            )}
          </button>
          <button
            type="button"
            className="desktop-sb-add"
            title={td("rail.addProject")}
            aria-label={td("rail.addProject")}
            onClick={workspace.openAddProjectPicker}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>

        {!workspace.projectsCollapsed && unstartedPinnedProjects.length > 0 && (
          <ul className="desktop-sb-pinned-list">
            {unstartedPinnedProjects.map((projectPath) => (
              <li key={projectPath} className="desktop-sb-pinned-row">
                <button
                  type="button"
                  className="desktop-sb-pinned-open"
                  title={projectPath}
                  onClick={() => workspace.openPinnedProject(projectPath)}
                >
                  <span className="desktop-sb-pinned-name">
                    {projectNameOf(projectPath) || projectPath}
                  </span>
                </button>
                <button
                  type="button"
                  className="desktop-sb-pinned-remove"
                  title={td("rail.removePinned")}
                  aria-label={td("rail.removePinned")}
                  onClick={() => workspace.removePinnedProject(projectPath)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * Top-level Archived entry docked at the bottom of the sessions panel,
 * outside the Projects tree so collapsing Projects never hides Archived.
 */
export function DesktopArchivedRow({
  count,
  label,
  onOpen,
}: {
  count: number;
  label: string;
  onOpen: () => void;
}) {
  if (count <= 0) return null;
  return (
    <div className="desktop-sb-archived-wrap">
      <button type="button" className="desktop-sb-archived" onClick={onOpen}>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="desktop-sb-archived-icon"
          aria-hidden="true"
        >
          <rect x="2" y="4" width="20" height="5" rx="1" />
          <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" />
          <path d="M10 13h4" />
        </svg>
        <span className="desktop-sb-archived-label">{label}</span>
        <svg
          width="11"
          height="11"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="desktop-sb-archived-chevron"
          aria-hidden="true"
        >
          <path d="M6 4l4 4-4 4" />
        </svg>
      </button>
    </div>
  );
}
