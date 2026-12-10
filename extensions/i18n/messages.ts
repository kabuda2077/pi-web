import { useCallback } from "react";
import { useI18n } from "@/hooks/useI18n";
import { translateMessage } from "@/lib/i18n/format";
import type { Locale, TranslationParams } from "@/lib/i18n/types";

const en = {
  "rail.tasks": "Tasks",
  "rail.chats": "Quick Chat",
  "rail.projects": "Projects",
  "rail.settings": "Settings",
  "rail.newChat": "New quick chat",
  "rail.addProject": "Add project",
  "rail.pinnedProjects": "Added projects",
  "rail.removePinned": "Remove from list",
  "file.revealInExplorer": "Show in Explorer",
  "window.minimize": "Minimize",
  "window.maximize": "Maximize",
  "window.restore": "Restore",
  "window.close": "Close",
  "tasks.title": "Tasks",
  "tasks.scope": "Across all projects and quick chats",
  "tasks.waiting": "Waiting for answer",
  "tasks.running": "Running",
  "tasks.recent": "Recent",
  "tasks.empty": "No conversations yet",
  "tasks.untitled": "Untitled conversation",
  "tasks.conversation": "Conversation",
  "tasks.updated": "Updated {time}",
  "chats.title": "Quick Chat",
  "chats.new": "New chat",
  "chats.empty": "Start a conversation without picking a project.",
  "chats.today": "Today",
  "chats.yesterday": "Yesterday",
  "chats.last7Days": "Last 7 days",
  "chats.older": "Older",
  "chats.folderError": "Could not prepare quick chat folder",
  "settings.tempChatFolder": "Quick chat folder",
  "settings.chooseChatFolder": "Choose folder",
  "settings.tempChatFolderNote": "New quick chats each get an isolated subfolder here. Existing chats keep their current folders.",
} as const;

export type DesktopMessageKey = keyof typeof en;

const zhCN: Record<DesktopMessageKey, string> = {
  "rail.tasks": "任务",
  "rail.chats": "通用对话",
  "rail.projects": "项目",
  "rail.settings": "设置",
  "rail.newChat": "新建通用对话",
  "rail.addProject": "添加项目",
  "rail.pinnedProjects": "已添加项目",
  "rail.removePinned": "从列表移除",
  "file.revealInExplorer": "在资源管理器中显示",
  "window.minimize": "最小化",
  "window.maximize": "最大化",
  "window.restore": "还原",
  "window.close": "关闭",
  "tasks.title": "任务",
  "tasks.scope": "汇总所有项目与通用对话",
  "tasks.waiting": "等待回复",
  "tasks.running": "运行中",
  "tasks.recent": "最近更新",
  "tasks.empty": "暂无会话",
  "tasks.untitled": "未命名对话",
  "tasks.conversation": "对话",
  "tasks.updated": "更新于 {time}",
  "chats.title": "通用对话",
  "chats.new": "新建对话",
  "chats.empty": "无需选择项目，随时发起独立对话。",
  "chats.today": "今天",
  "chats.yesterday": "昨天",
  "chats.last7Days": "最近 7 天",
  "chats.older": "更早",
  "chats.folderError": "无法准备通用对话目录",
  "settings.tempChatFolder": "通用对话目录",
  "settings.chooseChatFolder": "选择文件夹",
  "settings.tempChatFolderNote": "每个新建通用对话都会在此目录下获得独立子文件夹，已有对话保持原目录不变。",
};

const zhTW: Record<DesktopMessageKey, string> = {
  "rail.tasks": "任務",
  "rail.chats": "通用對話",
  "rail.projects": "專案",
  "rail.settings": "設定",
  "rail.newChat": "新增通用對話",
  "rail.addProject": "新增專案",
  "rail.pinnedProjects": "已新增專案",
  "rail.removePinned": "從清單移除",
  "file.revealInExplorer": "在檔案總管中顯示",
  "window.minimize": "最小化",
  "window.maximize": "最大化",
  "window.restore": "還原",
  "window.close": "關閉",
  "tasks.title": "任務",
  "tasks.scope": "彙整所有專案與通用對話",
  "tasks.waiting": "等待回覆",
  "tasks.running": "執行中",
  "tasks.recent": "最近更新",
  "tasks.empty": "尚無對話",
  "tasks.untitled": "未命名對話",
  "tasks.conversation": "對話",
  "tasks.updated": "更新於 {time}",
  "chats.title": "通用對話",
  "chats.new": "新增對話",
  "chats.empty": "無需選擇專案，隨時發起獨立對話。",
  "chats.today": "今天",
  "chats.yesterday": "昨天",
  "chats.last7Days": "最近 7 天",
  "chats.older": "更早",
  "chats.folderError": "無法準備通用對話目錄",
  "settings.tempChatFolder": "通用對話目錄",
  "settings.chooseChatFolder": "選擇資料夾",
  "settings.tempChatFolderNote": "每個新增通用對話都會在此目錄下獲得獨立子資料夾，既有對話維持原目錄不變。",
};

// Partial over Locale so any new upstream locale falls back cleanly to English without breaking typecheck.
export const desktopMessages: Partial<Record<Locale, Record<DesktopMessageKey, string>>> = {
  en,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
};

const messageTable: Record<string, Record<string, string>> = Object.fromEntries(
  Object.entries(desktopMessages).map(([locale, pack]) => [locale, pack as Record<string, string>]),
);

export function translateDesktopMessage(
  locale: Locale,
  key: DesktopMessageKey,
  params?: TranslationParams,
): string {
  const effectiveLocale: Locale = Object.hasOwn(desktopMessages, locale) ? locale : "en";
  return translateMessage(effectiveLocale, key, messageTable, params);
}

/** Typed translation helper for desktop-owned keys, synced with pi-web's active locale. */
export function useDesktopI18n() {
  const { locale } = useI18n();
  const td = useCallback(
    (key: DesktopMessageKey, params?: TranslationParams) => translateDesktopMessage(locale, key, params),
    [locale],
  );
  return { locale, td };
}
