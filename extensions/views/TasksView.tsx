"use client";

import { useEffect, useMemo } from "react";
import { sessionRowTitle } from "@/components/SessionTree";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { categorizeTasks, type TaskActivity } from "@/extensions/lib/task-groups";
import { isTempChatCwd } from "@/extensions/lib/path-keys";
import { formatRelativeTime } from "@/lib/i18n/format";
import { projectNameOf } from "@/lib/session-tree";
import { storedProjectName, type SessionUiState } from "@/lib/session-ui-state-shared";
import type { SessionInfo } from "@/lib/types";
import { workspaceKeyOf } from "@/lib/workspace-memory";

interface TasksViewProps {
  sessions: readonly SessionInfo[];
  activity: TaskActivity;
  uiState: SessionUiState;
  tempChatCwds: readonly string[];
  onOpenSession: (session: SessionInfo) => void;
  onClose: () => void;
}

export function TasksView({ sessions, activity, uiState, tempChatCwds, onOpenSession, onClose }: TasksViewProps) {
  const { locale, td } = useDesktopI18n();

  // Esc closes TasksView cleanly without aborting a background chat mounted underneath,
  // while letting active inputs, IME composition, menus, and modal dialogs handle Esc first.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      if (document.querySelector('[aria-modal="true"], dialog[open], [role="menu"]')) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.matches("input, textarea, select") || target.isContentEditable)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [onClose]);

  const groups = useMemo(
    () => categorizeTasks(sessions, activity, 25, uiState),
    [sessions, activity, uiState],
  );
  const totalVisible = groups.waiting.length + groups.running.length + groups.recent.length;

  return (
    <section className="desktop-tasks-page" aria-label={td("tasks.title")}>
      <div className="desktop-tasks-scroll">
        <div className="desktop-tasks-content">
          <header className="desktop-tasks-header">
            <h1 className="desktop-tasks-heading">{td("tasks.title")}</h1>
            <p className="desktop-tasks-scope">{td("tasks.scope")}</p>
          </header>

          {totalVisible === 0 && (
            <p role="status" className="desktop-tasks-empty">
              {td("tasks.empty")}
            </p>
          )}

          {(["waiting", "running", "recent"] as const).map((group) =>
            groups[group].length > 0 ? (
              <section className="desktop-tasks-group" data-group={group} key={group}>
                <h2 className="desktop-tasks-group-heading">
                  <span>{td(`tasks.${group}`)}</span>
                  <span className="desktop-tasks-count">{groups[group].length}</span>
                </h2>
                <ul className="desktop-tasks-list">
                  {groups[group].map((family) => {
                    const session = family.root;
                    const title = sessionRowTitle(session) || td("tasks.untitled");
                    const projectKey = workspaceKeyOf(session);
                    const project = isTempChatCwd(session.cwd, tempChatCwds)
                      ? td("chats.title")
                      : storedProjectName(uiState, projectKey)
                        || projectNameOf(session.projectRoot || session.cwd)
                        || td("tasks.conversation");
                    const date = Number.isFinite(Date.parse(family.latestModified))
                      ? formatRelativeTime(family.latestModified, locale)
                      : "";
                    const detail = group === "recent" ? "" : td(`tasks.${group}`);

                    return (
                      <li key={session.id}>
                        <button
                          type="button"
                          className="desktop-tasks-row"
                          onClick={() => onOpenSession(session)}
                        >
                          <span className="desktop-tasks-dot" data-state={group} aria-hidden="true" />
                          <span className="desktop-tasks-summary">
                            <span className="desktop-tasks-title" title={title}>
                              {title}
                            </span>
                            <span className="desktop-tasks-meta">
                              {detail}
                              {detail && date ? " · " : ""}
                              {date && (
                                <time dateTime={family.latestModified} title={family.latestModified}>
                                  {group === "recent" ? date : td("tasks.updated", { time: date })}
                                </time>
                              )}
                            </span>
                          </span>
                          <span className="desktop-tasks-project" title={project}>
                            {project}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null,
          )}
        </div>
      </div>
    </section>
  );
}
