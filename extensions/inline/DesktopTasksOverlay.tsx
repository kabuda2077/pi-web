"use client";

import { useDesktopWorkspace } from "@/extensions/lib/app-bridge";
import { TasksView } from "@/extensions/views/TasksView";

/** Rendered inside AppShell's center chat pane so the sidebar remains visible and interactive. */
export function DesktopTasksOverlay() {
  const workspace = useDesktopWorkspace();
  if (!workspace || !workspace.tasksOpen) return null;
  return (
    <TasksView
      sessions={workspace.sessions}
      activity={workspace.activity}
      uiState={workspace.uiState}
      tempChatCwds={workspace.tempChatCwds}
      onOpenSession={workspace.openSession}
      onClose={() => workspace.setTasksOpen(false)}
    />
  );
}
