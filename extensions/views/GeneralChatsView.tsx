"use client";

import { useMemo, useState } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import type { TaskActivity } from "@/extensions/lib/task-groups";
import { isTempChatCwd } from "@/extensions/lib/path-keys";
import { formatRelativeTime } from "@/lib/i18n/format";
import type { SessionInfo } from "@/lib/types";

type DateBucket = "today" | "yesterday" | "last7Days" | "older";
const BUCKETS: readonly DateBucket[] = ["today", "yesterday", "last7Days", "older"];

function bucketFor(modifiedIso: string, startOfToday: number): DateBucket {
  const ts = Date.parse(modifiedIso);
  if (!Number.isFinite(ts)) return "older";
  const dayMs = 24 * 60 * 60 * 1000;
  if (ts >= startOfToday) return "today";
  if (ts >= startOfToday - dayMs) return "yesterday";
  if (ts >= startOfToday - 7 * dayMs) return "last7Days";
  return "older";
}

interface GeneralChatsViewProps {
  sessions: readonly SessionInfo[];
  tempChatCwds: readonly string[];
  selectedSessionId: string | null;
  activity: TaskActivity;
  starting: boolean;
  error: string | null;
  onNewChat: () => void;
  onSelectSession: (session: SessionInfo) => void;
}

export function GeneralChatsView({
  sessions,
  tempChatCwds,
  selectedSessionId,
  activity,
  starting,
  error,
  onNewChat,
  onSelectSession,
}: GeneralChatsViewProps) {
  const { locale, td } = useDesktopI18n();
  const [collapsed, setCollapsed] = useState<ReadonlySet<DateBucket>>(() => new Set());

  const grouped = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const chats = sessions
      .filter((s) => isTempChatCwd(s.cwd, tempChatCwds))
      .sort((a, b) => (Date.parse(b.modified) || 0) - (Date.parse(a.modified) || 0));

    const map: Record<DateBucket, SessionInfo[]> = {
      today: [],
      yesterday: [],
      last7Days: [],
      older: [],
    };
    for (const chat of chats) {
      map[bucketFor(chat.modified, startOfToday)].push(chat);
    }
    return { total: chats.length, map };
  }, [sessions, tempChatCwds]);

  const toggleBucket = (bucket: DateBucket) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(bucket)) next.delete(bucket);
      else next.add(bucket);
      return next;
    });
  };

  return (
    <aside className="desktop-chats-panel" aria-label={td("chats.title")}>
      <header className="desktop-chats-header" data-desktop-drag="">
        <span className="desktop-chats-title">{td("chats.title")}</span>
        <button
          type="button"
          className="desktop-chats-new-btn"
          disabled={starting}
          title={td("chats.new")}
          aria-label={td("chats.new")}
          onClick={onNewChat}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </header>

      <div className="desktop-chats-scroll">
        {error && (
          <p role="alert" className="desktop-chats-error">
            {error}
          </p>
        )}

        {grouped.total === 0 ? (
          <div className="desktop-chats-empty">
            <p>{td("chats.empty")}</p>
            <button type="button" className="desktop-chats-empty-btn" disabled={starting} onClick={onNewChat}>
              {td("chats.new")}
            </button>
          </div>
        ) : (
          BUCKETS.map((bucket) => {
            const items = grouped.map[bucket];
            if (items.length === 0) return null;
            const isCollapsed = collapsed.has(bucket);
            return (
              <section className="desktop-chats-bucket" key={bucket}>
                <button
                  type="button"
                  className="desktop-chats-bucket-toggle"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleBucket(bucket)}
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={isCollapsed ? "is-collapsed" : undefined}
                    aria-hidden="true"
                  >
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                  <span>{td(`chats.${bucket}`)}</span>
                  <span className="desktop-chats-bucket-count">{items.length}</span>
                </button>
                {!isCollapsed && (
                  <ul className="desktop-chats-list">
                    {items.map((session) => {
                      const title = session.name?.trim() || session.firstMessage.trim() || td("tasks.untitled");
                      const selected = session.id === selectedSessionId;
                      const waiting = activity.awaitingInputSessionIds.has(session.id);
                      const running =
                        activity.runningSessionIds.has(session.id)
                        || activity.subagentsActiveSessionIds.has(session.id);
                      const state = waiting ? "waiting" : running ? "running" : undefined;
                      const time = Number.isFinite(Date.parse(session.modified))
                        ? formatRelativeTime(session.modified, locale)
                        : "";
                      return (
                        <li key={session.id}>
                          <button
                            type="button"
                            className={`desktop-chats-row${selected ? " is-selected" : ""}`}
                            aria-current={selected ? "page" : undefined}
                            onClick={() => onSelectSession(session)}
                          >
                            {state && <span className="desktop-tasks-dot" data-state={state} aria-hidden="true" />}
                            <span className="desktop-chats-row-title" title={title}>
                              {title}
                            </span>
                            {time && <span className="desktop-chats-row-time">{time}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })
        )}
      </div>
    </aside>
  );
}
