"use client";

import type { MouseEvent } from "react";
import { ConfigButton } from "@/components/SettingsUi";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopWorkspace } from "@/extensions/lib/app-bridge";
import { useDesktopHost } from "@/extensions/lib/desktop-bridge";
import {
  DESKTOP_REPO_URL,
  formatMegabytes,
  releaseTagUrl,
  updatePercent,
} from "@/extensions/lib/update-snooze";

export function useDesktopNotificationLabel(fallback: string): string {
  const host = useDesktopHost();
  const { td } = useDesktopI18n();
  return host ? td("settings.desktopNotifications") : fallback;
}

export function DesktopUpdateSettings() {
  const host = useDesktopHost();
  const workspace = useDesktopWorkspace();
  const { td } = useDesktopI18n();

  if (!host || !workspace) return null;

  const { update } = workspace;
  const appVersion = update.appVersion ?? host.appVersion ?? null;
  const pct = updatePercent(update.downloaded, update.total);

  const openLink = (url: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    void host.openExternal(url).catch(() => {});
  };

  let metaNode = null;
  let buttonLabel = td("settings.checkUpdates");
  let buttonPrimary = false;
  let buttonDisabled = false;
  let buttonAction = workspace.checkForUpdate;

  if (update.phase === "checking") {
    metaNode = <div className="desktop-upd-meta">{td("settings.checkingUpdatesNote")}</div>;
    buttonLabel = td("settings.checkingUpdates");
    buttonDisabled = true;
  } else if (update.phase === "uptodate") {
    metaNode = <div className="desktop-upd-meta is-ok">{td("settings.upToDate")}</div>;
  } else if (update.phase === "available" && update.version) {
    const changelogUrl = releaseTagUrl(update.version);
    metaNode = (
      <div className="desktop-upd-meta">
        <span>{td("settings.updateAvailableNote")}</span>
        <span className="desktop-upd-dot" aria-hidden="true">·</span>
        <a
          href={changelogUrl}
          target="_blank"
          rel="noreferrer"
          className="desktop-upd-link"
          onClick={openLink(changelogUrl)}
        >
          <span>{td("settings.changelog")}</span>
          <span aria-hidden="true">↗</span>
        </a>
        {update.snoozed && (
          <>
            <span className="desktop-upd-dot" aria-hidden="true">·</span>
            <span>{td("settings.sidebarSnoozed")}</span>
          </>
        )}
      </div>
    );
    buttonLabel = td("rail.updateAvailable", { version: update.version });
    buttonPrimary = true;
    buttonAction = workspace.installUpdate;
  } else if (update.phase === "downloading") {
    metaNode = (
      <div className="desktop-upd-meta">
        {update.version
          ? td("settings.downloadingNote", { version: update.version })
          : td("rail.updating")}
      </div>
    );
    buttonLabel = td("settings.downloading");
    buttonDisabled = true;
  } else if (update.phase === "installing") {
    metaNode = <div className="desktop-upd-meta">{td("settings.installingNote")}</div>;
    buttonLabel = td("settings.installing");
    buttonDisabled = true;
  } else if (update.phase === "error") {
    metaNode = (
      <div className="desktop-upd-meta is-error" role="alert">
        {td("settings.updateFailed", { error: update.error || "Unknown error" })}
      </div>
    );
    buttonLabel = update.version ? td("settings.retryUpdate") : td("settings.checkUpdates");
    buttonPrimary = Boolean(update.version);
    buttonAction = update.version ? workspace.installUpdate : workspace.checkForUpdate;
  }

  return (
    <section className="settings-general-section" aria-labelledby="settings-desktop-app-updates">
      <div className="desktop-upd-heading-row">
        <h3 className="settings-general-heading" id="settings-desktop-app-updates">
          {td("settings.appAndUpdates")}
        </h3>
        <a
          href={DESKTOP_REPO_URL}
          target="_blank"
          rel="noreferrer"
          className="desktop-upd-repo-link"
          onClick={openLink(DESKTOP_REPO_URL)}
        >
          <span>{td("settings.repoLink")}</span>
          <svg
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M7 17 17 7" />
            <path d="M7 7h10v10" />
          </svg>
        </a>
      </div>

      <div className="desktop-upd-stack">
        <div className="desktop-upd-row">
          <div className="desktop-upd-main">
            <div className="desktop-upd-version">
              {appVersion ? `Pi Desktop v${appVersion}` : "Pi Desktop"}
            </div>
            {metaNode}
          </div>
          <ConfigButton
            size="small"
            variant={buttonPrimary ? "primary" : "secondary"}
            disabled={buttonDisabled}
            onClick={buttonAction}
          >
            {buttonLabel}
          </ConfigButton>
        </div>

        {(update.phase === "downloading" || update.phase === "installing") && (
          <div className="desktop-upd-progress">
            <div className="desktop-upd-track">
              <div
                className={`desktop-upd-fill${update.phase === "installing" || pct === null ? " is-indeterminate" : ""}`}
                style={update.phase === "downloading" && pct !== null ? { width: `${pct}%` } : undefined}
              />
            </div>
            {update.phase === "downloading" && (
              <div className="desktop-upd-progress-meta">
                <span>{td("settings.downloading")}</span>
                <span className="desktop-upd-progress-num">
                  {update.total
                    ? `${formatMegabytes(update.downloaded)} / ${formatMegabytes(update.total)} · ${pct ?? 0}%`
                    : formatMegabytes(update.downloaded)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
