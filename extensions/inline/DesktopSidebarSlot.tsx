"use client";

import { useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { SidebarMenuAnchor } from "@/components/SidebarMenu";
import { ArchiveIcon, MoreIcon, PinIcon, SpinnerIcon } from "@/components/SidebarIcons";
import type { DesktopChatRow } from "@/extensions/hooks/useDesktopSidebar";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopWorkspace } from "@/extensions/lib/app-bridge";
import { normalizePathKey } from "@/extensions/lib/path-keys";
import { activeTaskCount } from "@/extensions/lib/task-groups";
import { useI18n } from "@/hooks/useI18n";
import { formatShortRelativeTime } from "@/lib/i18n/format";
import type { SessionFamily } from "@/lib/session-family";
import { projectNameOf, type SidebarListMode } from "@/lib/session-tree";
import { sessionRowTitle } from "@/components/SessionTree";

const INITIAL_CHATS_VISIBLE = 5;

export interface DesktopChatRowHandlers {
  renamingRootId: string | null;
  confirmDeleteRootId: string | null;
  activeMenuRowKey: string | null;
  onArchiveFamily: (family: SessionFamily) => void;
  onOpenRowMenu: (row: DesktopChatRow, anchor: SidebarMenuAnchor, opener: HTMLElement | null) => void;
  onRowContextMenu: (row: DesktopChatRow, event: ReactMouseEvent) => void;
  onRenameCommit: (family: SessionFamily, value: string) => void;
  onRenameCancel: () => void;
  onDeleteConfirm: (family: SessionFamily) => void;
  onDeleteCancel: () => void;
}

/**
 * Tasks toggle button placed inside pi-web's 36px sidebar header bar
 * alongside Search and Sort-by-date.
 */
export function DesktopTasksHeaderButton() {
  const workspace = useDesktopWorkspace();
  const { td } = useDesktopI18n();
  if (!workspace) return null;

  const taskCount = activeTaskCount(workspace.activity);
  const hasAwaiting = workspace.activity.awaitingInputSessionIds.size > 0;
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
        <span
          className={`desktop-tasks-header-dot${hasAwaiting ? " is-awaiting" : ""}`}
          aria-hidden="true"
        />
      )}
    </button>
  );
}

/**
 * Flat 2-level sidebar sections placed directly above pi-web's SessionTree:
 *   - Chats (quiet section label + "+" button + flat 1-level rows with native [Archive] [⋯] actions)
 *   - Projects (quiet section label + "+" button + inline unstarted pinned projects)
 *
 * Aligns strictly to pi-web's native sidebar grid while leaving SessionTree untouched.
 */
export function DesktopSidebarSlot({
  listMode = "projects",
  chatRows = [],
  projectCount = 0,
  rowHandlers,
}: {
  listMode?: SidebarListMode;
  chatRows?: readonly DesktopChatRow[];
  projectCount?: number;
  rowHandlers?: DesktopChatRowHandlers;
}) {
  const workspace = useDesktopWorkspace();
  const { t } = useI18n();
  const { locale, td } = useDesktopI18n();
  const [chatsCollapsed, setChatsCollapsed] = useState(false);
  const [showAllChats, setShowAllChats] = useState(false);
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});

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
    ? chatRows
    : chatRows.slice(0, INITIAL_CHATS_VISIBLE);
  const hiddenChatsCount = Math.max(0, chatRows.length - visibleChats.length);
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

      {/* 1. Chats */}
      <div className="desktop-sb-section">
        <div className="desktop-sb-section-head">
          <button
            type="button"
            className="desktop-sb-section-toggle"
            aria-expanded={!chatsCollapsed}
            onClick={() => setChatsCollapsed((v) => !v)}
          >
            <span className="desktop-sb-section-label">{td("rail.chats")}</span>
            {chatRows.length > 0 && (
              <span className="desktop-sb-dim-count">{chatRows.length}</span>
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

        {!chatsCollapsed && chatRows.length > 0 && (
          <div className="desktop-sb-chat-list-wrap">
            <ul className="desktop-sb-chat-list">
              {visibleChats.map((row) => {
                const session = row.family.root;
                const title = sessionRowTitle(session) || td("tasks.untitled");
                const selected = !workspace.tasksOpen && row.status.selected;
                const menuOpen = rowHandlers?.activeMenuRowKey === row.key;
                const time = Number.isFinite(Date.parse(row.family.latestModified))
                  ? formatShortRelativeTime(row.family.latestModified, locale)
                  : "";

                if (rowHandlers && rowHandlers.renamingRootId === session.id) {
                  const draft = renameDrafts[session.id] ?? title;
                  const commit = () => {
                    rowHandlers.onRenameCommit(row.family, draft);
                    setRenameDrafts((prev) => {
                      const next = { ...prev };
                      delete next[session.id];
                      return next;
                    });
                  };
                  return (
                    <li key={row.key} className="desktop-sb-chat-item is-renaming" data-row-key={row.key}>
                      <input
                        type="text"
                        className="desktop-sb-chat-rename"
                        value={draft}
                        aria-label={t("sidebar.rename")}
                        autoFocus
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setRenameDrafts((prev) => ({ ...prev, [session.id]: e.target.value }))}
                        onBlur={commit}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commit();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            rowHandlers.onRenameCancel();
                          }
                        }}
                      />
                    </li>
                  );
                }

                if (rowHandlers && rowHandlers.confirmDeleteRootId === session.id) {
                  return (
                    <li key={row.key} className="desktop-sb-chat-item is-confirming" data-row-key={row.key}>
                      <span className="desktop-sb-chat-title" title={title}>
                        {title}
                      </span>
                      <button
                        type="button"
                        className="desktop-sb-chat-confirm-btn is-danger"
                        onClick={() => rowHandlers.onDeleteConfirm(row.family)}
                      >
                        {t("sidebar.delete")}
                      </button>
                      <button
                        type="button"
                        className="desktop-sb-chat-confirm-btn"
                        onClick={() => rowHandlers.onDeleteCancel()}
                      >
                        {t("sidebar.cancel")}
                      </button>
                    </li>
                  );
                }

                const canArchive = !row.status.transient && !row.status.running;
                const canMenu = !row.status.transient;

                return (
                  <li
                    key={row.key}
                    data-row-key={row.key}
                    className={`desktop-sb-chat-item${selected ? " is-selected" : ""}${menuOpen ? " is-menu-open" : ""}`}
                    onContextMenu={rowHandlers ? (e) => rowHandlers.onRowContextMenu(row, e) : undefined}
                  >
                    <button
                      type="button"
                      className="desktop-sb-chat-row"
                      aria-current={selected ? "page" : undefined}
                      onClick={() => workspace.openSession(session)}
                    >
                      {row.context === "pinned" && (
                        <PinIcon size={10} className="desktop-sb-chat-pin" label={t("sidebar.pinned")} />
                      )}
                      <span className="desktop-sb-chat-title" title={title}>
                        {title}
                      </span>
                      <span className="desktop-sb-chat-meta">
                        {row.status.awaiting ? (
                          <span className="session-tree-awaiting" role="img" aria-label={t("sidebar.agentAwaitingInput")} />
                        ) : row.status.running ? (
                          <SpinnerIcon size={12} label={t("sidebar.agentRunning")} />
                        ) : row.status.unread ? (
                          <span className="session-tree-unread" role="img" aria-label={t("sidebar.newSessionActivity")} />
                        ) : (
                          time && <span className="desktop-sb-chat-time">{time}</span>
                        )}
                      </span>
                    </button>
                    {rowHandlers && canMenu && (
                      <span className="desktop-sb-chat-actions">
                        {canArchive && (
                          <button
                            type="button"
                            className="desktop-sb-chat-action"
                            title={t("sidebar.archive")}
                            aria-label={t("sidebar.archive")}
                            onClick={(e) => {
                              e.stopPropagation();
                              rowHandlers.onArchiveFamily(row.family);
                            }}
                          >
                            <ArchiveIcon size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className={`desktop-sb-chat-action${menuOpen ? " is-active" : ""}`}
                          title={t("sidebar.sessionActions")}
                          aria-label={t("sidebar.sessionActions")}
                          aria-haspopup="menu"
                          aria-expanded={menuOpen}
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            rowHandlers.onOpenRowMenu(
                              row,
                              { kind: "rect", rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }, align: "end" },
                              e.currentTarget,
                            );
                          }}
                        >
                          <MoreIcon size={13} />
                        </button>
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
            {showAllChats && chatRows.length > INITIAL_CHATS_VISIBLE && (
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
        <ArchiveIcon size={13} className="desktop-sb-archived-icon" />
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
