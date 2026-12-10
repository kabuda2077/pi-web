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
  "file.revealInExplorer": "Show in Explorer",
  "window.minimize": "Minimize",
  "window.maximize": "Maximize",
  "window.restore": "Restore",
  "window.close": "Close",
} as const;

export type DesktopMessageKey = keyof typeof en;

const zhCN: Record<DesktopMessageKey, string> = {
  "rail.tasks": "任务",
  "rail.chats": "通用对话",
  "rail.projects": "项目",
  "rail.settings": "设置",
  "rail.newChat": "新建通用对话",
  "rail.addProject": "添加项目",
  "file.revealInExplorer": "在资源管理器中显示",
  "window.minimize": "最小化",
  "window.maximize": "最大化",
  "window.restore": "还原",
  "window.close": "关闭",
};

const zhTW: Record<DesktopMessageKey, string> = {
  "rail.tasks": "任務",
  "rail.chats": "通用對話",
  "rail.projects": "專案",
  "rail.settings": "設定",
  "rail.newChat": "新增通用對話",
  "rail.addProject": "新增專案",
  "file.revealInExplorer": "在檔案總管中顯示",
  "window.minimize": "最小化",
  "window.maximize": "最大化",
  "window.restore": "還原",
  "window.close": "關閉",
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
