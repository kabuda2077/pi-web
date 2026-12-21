; Tauri's NSIS installer only adds files during an overwrite install.
; Clearing the bundled server's node_modules before extracting the fresh tree
; prevents stale nested packages from shadowing updated dependencies.
!macro NSIS_HOOK_PREINSTALL
  RMDir /r "$INSTDIR\server\node_modules"
!macroend
