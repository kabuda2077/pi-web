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
        width="12"
        height="12"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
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
      {button("minimize", td("window.minimize"), "M1.5 6h9")}
      {button(
        "toggle-maximize",
        td(maximized ? "window.restore" : "window.maximize"),
        maximized
          ? "M3.5 3.5V2.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1M2.5 3.5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z"
          : "M2.5 1.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z",
      )}
      {button("close", td("window.close"), "M1.75 1.75l8.5 8.5M10.25 1.75l-8.5 8.5")}
    </div>
  );
}
