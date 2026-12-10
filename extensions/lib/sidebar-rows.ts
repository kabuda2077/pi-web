import type { SidebarListMode, SidebarRow } from "@/lib/session-tree";
import { isTempChatCwd } from "./path-keys";

/**
 * Adapts pi-web's flat SessionTree rows for the integrated desktop sidebar:
 * - Removes footer-open (replaced by Projects "+") and footer-archived (docked outside Projects).
 * - Removes top-spacer in projects mode so the first project sits tightly below the Projects header.
 * - In chronological ("recent") or pinned rows, labels quick-chat sessions with the localized
 *   "Chats" / "对话" label instead of their raw folder UUID.
 */
export function adaptDesktopTreeRows(
  rows: readonly SidebarRow[],
  listMode: SidebarListMode,
  tempChatCwds: readonly string[],
  chatsLabel: string,
): SidebarRow[] {
  const result: SidebarRow[] = [];
  for (const row of rows) {
    if (
      row.kind === "footer-open"
      || row.kind === "footer-archived"
      || row.key === "footer-spacer"
    ) {
      continue;
    }
    if (listMode === "projects" && row.key === "top-spacer") {
      continue;
    }
    if (
      row.kind === "session"
      && (row.context === "recent" || row.context === "pinned")
      && isTempChatCwd(row.project.root, tempChatCwds)
    ) {
      result.push({
        ...row,
        project: { ...row.project, name: chatsLabel },
      });
      continue;
    }
    result.push(row);
  }
  return result;
}

/** Excludes quick-chat directories from project picker dropdowns. */
export function filterDesktopProjectChoices<T extends { root: string }>(
  choices: readonly T[],
  tempChatCwds: readonly string[],
): T[] {
  return choices.filter((choice) => !isTempChatCwd(choice.root, tempChatCwds));
}

/** Masks a quick-chat directory's raw folder name via ProjectChoice.alias ("Chats" / "对话") in pickers. */
export function displayDesktopProject<T extends { root: string; alias?: string }>(
  project: T,
  tempChatCwds: readonly string[],
  chatsLabel: string,
): T {
  return isTempChatCwd(project.root, tempChatCwds)
    ? { ...project, alias: chatsLabel }
    : project;
}
