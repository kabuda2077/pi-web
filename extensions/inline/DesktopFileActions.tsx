"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { getDesktopHost, useDesktopHost } from "@/extensions/lib/desktop-bridge";
import { copyText } from "@/lib/clipboard";

const FILE_MENU_EVENT = "pi-desktop:open-file-menu";

interface FileMenuRequest {
  x: number;
  y: number;
  filePath: string;
  selection: string;
  open: () => void;
}

/** Button rendered left of Download in FileViewer; absent in ordinary browsers. */
export function RevealFileButton({ filePath }: { filePath: string }) {
  const host = useDesktopHost();
  const { td } = useDesktopI18n();
  if (!host) return null;
  const label = td("file.revealInExplorer");
  return (
    <button
      type="button"
      className="file-viewer-icon-button"
      title={label}
      aria-label={label}
      onClick={() => {
        host.revealFile(filePath).catch((err) => console.error("Reveal in Explorer failed", err));
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 8a2 2 0 0 1 2-2h3.4l1.9 1.9H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      </svg>
    </button>
  );
}

/** Triggers the themed desktop file-link context menu on local file links in chat. */
export function openFileLinkContextMenu(
  event: MouseEvent,
  filePath: string,
  open: () => void,
): void {
  if (!getDesktopHost()) return;
  event.preventDefault();
  const selection = window.getSelection()?.toString() ?? "";
  window.dispatchEvent(
    new CustomEvent<FileMenuRequest>(FILE_MENU_EVENT, {
      detail: { x: event.clientX, y: event.clientY, filePath, selection, open },
    }),
  );
}

/** Mounted once in DesktopFrame to display the themed context menu for local file links. */
export function FileLinkMenu() {
  const host = useDesktopHost();
  const { td } = useDesktopI18n();
  const [menu, setMenu] = useState<FileMenuRequest | null>(null);

  useEffect(() => {
    if (!host) return;
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<FileMenuRequest>).detail;
      if (detail) setMenu(detail);
    };
    const onDismiss = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener(FILE_MENU_EVENT, onOpen);
    window.addEventListener("pointerdown", onDismiss);
    window.addEventListener("blur", onDismiss);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener(FILE_MENU_EVENT, onOpen);
      window.removeEventListener("pointerdown", onDismiss);
      window.removeEventListener("blur", onDismiss);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [host]);

  if (!host || !menu) return null;

  const isDrivePath = /^[a-zA-Z]:[\\/]/.test(menu.filePath);
  const left = Math.min(menu.x, window.innerWidth - 208);
  const top = Math.min(menu.y, window.innerHeight - 160);

  return (
    <div
      role="menu"
      className="desktop-context-menu"
      style={{ left: Math.max(8, left), top: Math.max(8, top) }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        role="menuitem"
        className="desktop-context-menu-item"
        onClick={() => {
          const open = menu.open;
          setMenu(null);
          open();
        }}
      >
        {td("file.open")}
      </button>
      <div className="desktop-context-menu-sep" role="separator" />
      <button
        type="button"
        role="menuitem"
        className="desktop-context-menu-item"
        disabled={!isDrivePath}
        onClick={() => {
          const target = menu.filePath;
          setMenu(null);
          void host.revealFile(target);
        }}
      >
        {td("file.revealInExplorer")}
      </button>
      <button
        type="button"
        role="menuitem"
        className="desktop-context-menu-item"
        disabled={!isDrivePath}
        onClick={() => {
          const target = menu.filePath;
          setMenu(null);
          void copyText(target);
        }}
      >
        {td("file.copyPath")}
      </button>
      {menu.selection && (
        <>
          <div className="desktop-context-menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="desktop-context-menu-item"
            onClick={() => {
              const text = menu.selection;
              setMenu(null);
              void copyText(text);
            }}
          >
            {td("file.copySelection")}
          </button>
        </>
      )}
    </div>
  );
}
