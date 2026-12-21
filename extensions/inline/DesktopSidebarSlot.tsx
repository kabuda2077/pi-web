"use client";

import { useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { SidebarMenuAnchor } from "@/components/SidebarMenu";
import { ArchiveIcon, MoreIcon, PinIcon, SpinnerIcon } from "@/components/SidebarIcons";
import type { DesktopChatRow } from "@/extensions/hooks/useDesktopSidebar";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopWorkspace } from "@/extensions/lib/app-bridge";
import { updatePercent } from "@/extensions/lib/update-snooze";
import { activeTaskCount } from "@/extensions/lib/task-groups";
import { useI18n } from "@/hooks/useI18n";
import { formatShortRelativeTime } from "@/lib/i18n/format";
import type { SessionFamily } from "@/lib/session-family";
import type { SidebarListMode } from "@/lib/session-tree";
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

  const taskCount = activeTaskCount(workspace.activity, workspace.sessions);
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
 *   - Projects (quiet section label + "+" button; all projects render natively inside SessionTree)
 *
 * Aligns strictly to pi-web's native sidebar grid while leaving SessionTree untouched.
 */
export function DesktopSidebarSlot({
  listMode = "projects",
  chatRows = [],
  projectCount = 0,
  onAddProject,
  rowHandlers,
}: {
  listMode?: SidebarListMode;
  chatRows?: readonly DesktopChatRow[];
  projectCount?: number;
  onAddProject?: (opener: HTMLElement | null) => void;
  rowHandlers?: DesktopChatRowHandlers;
}) {
  const workspace = useDesktopWorkspace();
  const { t } = useI18n();
  const { locale, td } = useDesktopI18n();
  const [chatsCollapsed, setChatsCollapsed] = useState(false);
  const [showAllChats, setShowAllChats] = useState(false);
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});
  const settledRenameIdRef = useRef<string | null>(null);

  if (!workspace) return null;

  // In chronological ("recent") mode, pi-web renders one unified timeline across
  // all chats and projects, so omit the Chats/Projects top sections.
  if (listMode === "recent") {
    return null;
  }

  const visibleChats = showAllChats
    ? chatRows
    : chatRows.slice(0, INITIAL_CHATS_VISIBLE);
  const hiddenChatsCount = Math.max(0, chatRows.length - visibleChats.length);

  return (
    <div className="desktop-sidebar-sections">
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
                  const clearDraft = () => {
                    setRenameDrafts((prev) => {
                      if (!Object.hasOwn(prev, session.id)) return prev;
                      const next = { ...prev };
                      delete next[session.id];
                      return next;
                    });
                  };
                  const commit = () => {
                    if (settledRenameIdRef.current === session.id) return;
                    settledRenameIdRef.current = session.id;
                    rowHandlers.onRenameCommit(row.family, draft);
                    clearDraft();
                  };
                  const cancel = () => {
                    if (settledRenameIdRef.current === session.id) return;
                    settledRenameIdRef.current = session.id;
                    clearDraft();
                    rowHandlers.onRenameCancel();
                  };
                  return (
                    <li key={row.key} className="desktop-sb-chat-item is-renaming" data-row-key={row.key}>
                      <input
                        type="text"
                        className="desktop-sb-chat-rename"
                        value={draft}
                        aria-label={t("sidebar.rename")}
                        autoFocus
                        onFocus={(e) => {
                          settledRenameIdRef.current = null;
                          e.currentTarget.select();
                        }}
                        onChange={(e) => setRenameDrafts((prev) => ({ ...prev, [session.id]: e.target.value }))}
                        onBlur={commit}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commit();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            cancel();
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

      {/* 2. Projects section label */}
      <div className="desktop-sb-section desktop-sb-projects-section">
        <div className="desktop-sb-section-head">
          <button
            type="button"
            className="desktop-sb-section-toggle"
            aria-expanded={!workspace.projectsCollapsed}
            onClick={() => workspace.setProjectsCollapsed(!workspace.projectsCollapsed)}
          >
            <span className="desktop-sb-section-label">{td("rail.projects")}</span>
            {projectCount > 0 && (
              <span className="desktop-sb-dim-count">{projectCount}</span>
            )}
          </button>
          <button
            type="button"
            className="desktop-sb-add"
            title={td("rail.addProject")}
            aria-label={td("rail.addProject")}
            onClick={(event) => {
              workspace.setProjectsCollapsed(false);
              workspace.setTasksOpen(false);
              onAddProject?.(event.currentTarget);
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Bottom sidebar dock hosting the dismissible desktop update strip (when an
 * update is available or active) and the top-level Archived entry.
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
  const workspace = useDesktopWorkspace();
  const { td } = useDesktopI18n();
  const update = workspace?.update;

  let updateNode = null;
  if (workspace && update) {
    if (update.snoozeToast && update.version) {
      updateNode = (
        <div className="desktop-sb-update-row is-snoozed-toast" role="status">
          <div className="desktop-sb-update-main">
            <span className="desktop-sb-update-text">
              {td("rail.snoozeToast", { version: update.version })}
            </span>
          </div>
          <button
            type="button"
            className="desktop-sb-update-undo"
            onClick={workspace.undoSnoozeUpdate}
          >
            {td("rail.undo")}
          </button>
        </div>
      );
    } else if (update.phase === "available" && update.version && !update.snoozed) {
      updateNode = (
        <div className="desktop-sb-update-row">
          <button
            type="button"
            className="desktop-sb-update-main"
            onClick={workspace.installUpdate}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="desktop-sb-update-icon"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="m16 12-4-4-4 4" />
              <path d="M12 16V8" />
            </svg>
            <span className="desktop-sb-update-text">
              {td("rail.updateAvailable", { version: update.version })}
            </span>
          </button>
          <button
            type="button"
            className="desktop-sb-update-close"
            title={td("rail.snoozeHint")}
            aria-label={td("rail.snoozeHint")}
            onClick={workspace.snoozeUpdate}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      );
    } else if (update.phase === "downloading") {
      const pct = updatePercent(update.downloaded, update.total);
      updateNode = (
        <div className="desktop-sb-update-row" role="status">
          <button type="button" className="desktop-sb-update-main" disabled>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="desktop-sb-update-icon"
              aria-hidden="true"
            >
              <path d="M12 3v12" />
              <path d="m7 10 5 5 5-5" />
              <path d="M5 21h14" />
            </svg>
            <span className="desktop-sb-update-text">
              {update.version
                ? td("rail.downloading", { version: update.version })
                : td("rail.updating")}
            </span>
            {pct !== null && <span className="desktop-sb-update-pct">{pct}%</span>}
          </button>
          <div className="desktop-sb-update-bar">
            <div
              className={`desktop-sb-update-bar-fill${pct === null ? " is-indeterminate" : ""}`}
              style={pct !== null ? { width: `${pct}%` } : undefined}
            />
          </div>
        </div>
      );
    } else if (update.phase === "installing") {
      updateNode = (
        <div className="desktop-sb-update-row" role="status">
          <button type="button" className="desktop-sb-update-main" disabled>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="desktop-sb-update-icon"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            <span className="desktop-sb-update-text">{td("rail.installing")}</span>
          </button>
          <div className="desktop-sb-update-bar">
            <div className="desktop-sb-update-bar-fill is-indeterminate" />
          </div>
        </div>
      );
    } else if (update.phase === "error" && update.version && !update.snoozed) {
      updateNode = (
        <div className="desktop-sb-update-row is-error" role="alert">
          <button
            type="button"
            className="desktop-sb-update-main"
            title={update.error ?? undefined}
            onClick={workspace.installUpdate}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="desktop-sb-update-icon"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v4" />
              <path d="M12 16h.01" />
            </svg>
            <span className="desktop-sb-update-text">{td("rail.updateFailed")}</span>
          </button>
          <button
            type="button"
            className="desktop-sb-update-close"
            title={td("rail.dismiss")}
            aria-label={td("rail.dismiss")}
            onClick={workspace.snoozeUpdate}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      );
    }
  }

  if (count <= 0 && !updateNode) return null;
  return (
    <div className="desktop-sb-archived-wrap">
      {updateNode}
      {count > 0 && (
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
      )}
    </div>
  );
}
