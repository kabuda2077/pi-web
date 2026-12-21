"use client";

import { useEffect, useRef, useState } from "react";
import { DirectoryPicker } from "@/components/DirectoryPicker";
import { ConfigButton } from "@/components/SettingsUi";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { DesktopUpdateSettings } from "@/extensions/inline/DesktopUpdateSettings";
import { useDesktopWorkspace } from "@/extensions/lib/app-bridge";
import { useI18n } from "@/hooks/useI18n";

async function requestRoot(options?: RequestInit): Promise<string> {
  const response = await fetch("/api/desktop/temp-chats", options);
  const data = (await response.json()) as { root?: string; error?: string };
  if (!response.ok || typeof data.root !== "string") {
    throw new Error(data.error ?? `HTTP ${response.status}`);
  }
  return data.root;
}

export function TempChatSettings() {
  const { t } = useI18n();
  const { td } = useDesktopI18n();
  const workspace = useDesktopWorkspace();
  const [root, setRoot] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const opener = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    requestRoot({ signal: controller.signal })
      .then(setRoot)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, []);

  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };

  const save = async (nextPath: string) => {
    setSaving(true);
    setError("");
    try {
      const updated = await requestRoot({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ root: nextPath }),
      });
      setRoot(updated);
      workspace?.onTempChatRootChanged(updated);
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="settings-general-section" aria-labelledby="settings-desktop-temp-chat-folder">
        <h3 className="settings-general-heading" id="settings-desktop-temp-chat-folder">
          {td("settings.tempChatFolder")}
        </h3>
        <div className="settings-chat-options">
          <div className="settings-chat-option settings-chat-switch-option">
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {root ?? (error ? null : t("i18n.loading"))}
            </span>
            <ConfigButton
              ref={opener}
              size="small"
              disabled={root === null && !error}
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
            >
              {td("settings.chooseChatFolder")}
            </ConfigButton>
          </div>
        </div>
        <p className="settings-general-description">{td("settings.tempChatFolderNote")}</p>
        {error && !open && (
          <p role="alert" className="settings-general-error">
            {error}
          </p>
        )}
        {open && (
          <div onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}>
            <DirectoryPicker
              initialPath={root ?? undefined}
              busy={saving}
              error={error}
              onCancel={close}
              onSelect={(p) => void save(p)}
            />
          </div>
        )}
      </section>
      <DesktopUpdateSettings />
    </>
  );
}
