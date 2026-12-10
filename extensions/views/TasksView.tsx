"use client";

import { useEffect, useMemo } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { categorizeTasks, type TaskActivity } from "@/extensions/lib/task-groups";
import { isTempChatCwd } from "@/extensions/lib/path-keys";
import { formatRelativeTime } from "@/lib/i18n/format";
import { projectNameOf } from "@/lib/session-tree";
import type { SessionInfo } from "@/lib/types";

interface TasksViewProps {
  sessions: readonly SessionInfo[];
  activity: TaskActivity;
  tempChatCwds: readonly string[];
  onOpenSession: (session: SessionInfo) => void;
}

export function TasksView({ sessions, activity, tempChatCwds, onOpenSession }: TasksViewProps) {
  const { locale, td } = useDesktopI18n();

  // Keep Esc in TasksView from aborting a background chat mounted underneath.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);

  const groups = useMemo(() => categorizeTasks(sessions, activity), [sessions, activity]);

  return (
    <section className="desktop-tasks-page" aria-label={td("tasks.title")}>
      <div className="desktop-tasks-topbar" data-desktop-drag="" data-caption-edge="right" />
      <div className="desktop-tasks-scroll">
        <div className="desktop-tasks-content">
          <header className="desktop-tasks-header">
            <h1 className="desktop-tasks-heading">{td("tasks.title")}</h1>
            <p className="desktop-tasks-scope">{td("tasks.scope")}</p>
          </header>

          {sessions.length === 0 && (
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
                  {groups[group].map((session) => {
                    const relation = session.relation?.kind === "subagent" ? session.relation : undefined;
                    const title =
                      relation?.description.trim()
                      || session.name?.trim()
                      || session.firstMessage.trim()
                      || td("tasks.untitled");
                    const project = isTempChatCwd(session.cwd, tempChatCwds)
                      ? td("chats.title")
                      : projectNameOf(session.projectRoot || session.cwd) || td("tasks.conversation");
                    const date = Number.isFinite(Date.parse(session.modified))
                      ? formatRelativeTime(session.modified, locale)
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
                                <time dateTime={session.modified} title={session.modified}>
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
