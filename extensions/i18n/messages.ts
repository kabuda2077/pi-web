import { useCallback } from "react";
import { useI18n } from "@/hooks/useI18n";
import { translateMessage } from "@/lib/i18n/format";
import type { Locale, TranslationParams } from "@/lib/i18n/types";

const en = {
  "rail.tasks": "Tasks",
  "rail.chats": "Chats",
  "rail.projects": "Projects",
  "rail.updateAvailable": "Update to v{version}",
  "rail.updating": "Updating…",
  "rail.newChat": "New chat",
  "rail.addProject": "Add project",
  "file.revealInExplorer": "Show in Explorer",
  "file.open": "Open",
  "file.copyPath": "Copy path",
  "file.copySelection": "Copy selection",
  "turnNavigator.label": "Conversation turns",
  "turnNavigator.turn": "Turn {number} of {total}",
  "turnNavigator.groupTurns": "{count} turns",
  "models.importContext": "Default context window for imported models",
  "models.importContextPlaceholder": "Optional token count, e.g. 128000",
  "models.importApplyAll": "Apply to all",
  "models.importApplied": "Applied",
  "models.importLoading": "Filling model metadata from models.dev…",
  "models.importDone": "Filled metadata for {matched} of {total} imported models.",
  "models.importPartial": "Filled {matched} of {total} models (some catalog lookups failed).",
  "window.minimize": "Minimize",
  "window.maximize": "Maximize",
  "window.restore": "Restore",
  "window.close": "Close",
  "tasks.title": "Tasks",
  "tasks.scope": "Across all projects and chats",
  "tasks.waiting": "Waiting for answer",
  "tasks.running": "Running",
  "tasks.recent": "Recent",
  "tasks.empty": "No conversations yet",
  "tasks.untitled": "Untitled conversation",
  "tasks.conversation": "Conversation",
  "tasks.updated": "Updated {time}",
  "chats.title": "Chats",
  "chats.showMore": "Show {count} more",
  "chats.showLess": "Show fewer",
  "chats.folderError": "Could not prepare chat folder",
  "settings.tempChatFolder": "Chat folder",
  "settings.chooseChatFolder": "Choose folder",
  "settings.tempChatFolderNote": "New chats each get an isolated subfolder here. Existing chats keep their current folders.",
} as const;

export type DesktopMessageKey = keyof typeof en;

const zhCN: Record<DesktopMessageKey, string> = {
  "rail.tasks": "任务",
  "rail.chats": "对话",
  "rail.projects": "项目",
  "rail.updateAvailable": "更新至 v{version}",
  "rail.updating": "正在更新…",
  "rail.newChat": "新建对话",
  "rail.addProject": "添加项目",
  "file.revealInExplorer": "在资源管理器中显示",
  "file.open": "打开",
  "file.copyPath": "复制路径",
  "file.copySelection": "复制选中文本",
  "turnNavigator.label": "对话轮次导航",
  "turnNavigator.turn": "第 {number} / {total} 轮",
  "turnNavigator.groupTurns": "共 {count} 轮",
  "models.importContext": "导入模型默认上下文窗口",
  "models.importContextPlaceholder": "可选 token 数，例如 128000",
  "models.importApplyAll": "应用到全部",
  "models.importApplied": "已应用",
  "models.importLoading": "正在从 models.dev 补全模型元数据…",
  "models.importDone": "已为 {total} 个导入模型中的 {matched} 个补全元数据。",
  "models.importPartial": "已补全 {matched} / {total} 个模型（部分目录查询失败）。",
  "window.minimize": "最小化",
  "window.maximize": "最大化",
  "window.restore": "还原",
  "window.close": "关闭",
  "tasks.title": "任务",
  "tasks.scope": "汇总所有项目与对话",
  "tasks.waiting": "等待回复",
  "tasks.running": "运行中",
  "tasks.recent": "最近更新",
  "tasks.empty": "暂无会话",
  "tasks.untitled": "未命名对话",
  "tasks.conversation": "对话",
  "tasks.updated": "更新于 {time}",
  "chats.title": "对话",
  "chats.showMore": "展开其余 {count} 个",
  "chats.showLess": "收起",
  "chats.folderError": "无法准备对话目录",
  "settings.tempChatFolder": "对话目录",
  "settings.chooseChatFolder": "选择文件夹",
  "settings.tempChatFolderNote": "每个新建对话都会在此目录下获得独立子文件夹，已有对话保持原目录不变。",
};

const zhTW: Record<DesktopMessageKey, string> = {
  "rail.tasks": "任務",
  "rail.chats": "對話",
  "rail.projects": "專案",
  "rail.updateAvailable": "更新至 v{version}",
  "rail.updating": "正在更新…",
  "rail.newChat": "新增對話",
  "rail.addProject": "新增專案",
  "file.revealInExplorer": "在檔案總管中顯示",
  "file.open": "開啟",
  "file.copyPath": "複製路徑",
  "file.copySelection": "複製選取文字",
  "turnNavigator.label": "對話輪次導覽",
  "turnNavigator.turn": "第 {number} / {total} 輪",
  "turnNavigator.groupTurns": "共 {count} 輪",
  "models.importContext": "匯入模型預設上下文視窗",
  "models.importContextPlaceholder": "可選 token 數，例如 128000",
  "models.importApplyAll": "套用到全部",
  "models.importApplied": "已套用",
  "models.importLoading": "正在從 models.dev 補齊模型中繼資料…",
  "models.importDone": "已為 {total} 個匯入模型中的 {matched} 個補齊中繼資料。",
  "models.importPartial": "已補齊 {matched} / {total} 個模型（部分目錄查詢失敗）。",
  "window.minimize": "最小化",
  "window.maximize": "最大化",
  "window.restore": "還原",
  "window.close": "關閉",
  "tasks.title": "任務",
  "tasks.scope": "彙整所有專案與對話",
  "tasks.waiting": "等待回覆",
  "tasks.running": "執行中",
  "tasks.recent": "最近更新",
  "tasks.empty": "尚無對話",
  "tasks.untitled": "未命名對話",
  "tasks.conversation": "對話",
  "tasks.updated": "更新於 {time}",
  "chats.title": "對話",
  "chats.showMore": "展開其餘 {count} 個",
  "chats.showLess": "收合",
  "chats.folderError": "無法準備對話目錄",
  "settings.tempChatFolder": "對話目錄",
  "settings.chooseChatFolder": "選擇資料夾",
  "settings.tempChatFolderNote": "每個新增對話都會在此目錄下獲得獨立子資料夾，既有對話維持原目錄不變。",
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
