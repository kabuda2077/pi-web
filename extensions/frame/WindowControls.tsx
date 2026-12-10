"use client";

import { useEffect, useState } from "react";
import { useDesktopI18n } from "@/extensions/i18n/messages";
import { useDesktopHost, type WindowAction } from "@/extensions/lib/desktop-bridge";

const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [role="tab"], [role="menuitem"], .panel-resize-handle, [data-window-controls]';

/**
 * Top-right Windows caption buttons (Minimize, Maximize/Restore, Close) fused
 * into the 36px toolbar height, plus delegated native dragging for frameless bars.
 */
export function WindowControls() {
  const host = useDesktopHost();
  const { td } = useDesktopI18n();
  const [maximized, setMaximized] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!host) return;
    // Re-assert shell attributes after React hydration so they can never be stripped.
    document.documentElement.setAttribute("data-desktop-shell", "tauri");
    document.documentElement.setAttribute("data-desktop-caption", "");

    let active = true;
    const apply = (state: { maximized: boolean; fullscreen: boolean } | null) => {
      if (!active || !state) return;
      setMaximized(state.maximized);
      setFullscreen(state.fullscreen);
      document.documentElement.toggleAttribute("data-desktop-fullscreen", state.fullscreen);
    };

    const unsubscribe = host.onWindowState(apply);
    void host.getWindowState().then(apply, () => {});
    return () => {
      active = false;
      unsubscribe();
      document.documentElement.removeAttribute("data-desktop-fullscreen");
    };
  }, [host]);

  // Delegated Win32 drag, double-click maximize, and F11 fullscreen toggle.
  useEffect(() => {
    if (!host) return;
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || fullscreen) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return;
      const bar = target.closest("[data-desktop-bar], [data-desktop-drag], .sidebar-header-spacer, .sidebar-header");
      if (!bar || target.closest(INTERACTIVE_SELECTOR)) return;

      if (event.detail === 2) {
        void host.windowAction("toggle-maximize");
      } else {
        void host.startDragging();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F11") {
        event.preventDefault();
        void host.windowAction("toggle-fullscreen");
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [host, fullscreen]);

  if (!host || fullscreen) return null;

  const button = (action: WindowAction, label: string, path: string) => (
    <button
      type="button"
      data-window-action={action}
      data-maximized={action === "toggle-maximize" ? String(maximized) : undefined}
      aria-label={label}
      title={label}
      onClick={() => void host.windowAction(action)}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    </button>
  );

  return (
    <div data-window-controls="">
      {button("minimize", td("window.minimize"), "M5.5 14.5h13")}
      {button(
        "toggle-maximize",
        td(maximized ? "window.restore" : "window.maximize"),
        maximized
          ? "M8.5 7.5V6a2 2 0 0 1 2-2H17a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-1.5M6.8 8.5h6.4a2.3 2.3 0 0 1 2.3 2.3v6.4a2.3 2.3 0 0 1-2.3 2.3H6.8a2.3 2.3 0 0 1-2.3-2.3v-6.4a2.3 2.3 0 0 1 2.3-2.3z"
          : "M7.5 5.5h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z",
      )}
      {button("close", td("window.close"), "M6.5 6.5l11 11m0-11-11 11")}
    </div>
  );
}
