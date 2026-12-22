; Tauri's NSIS installer only adds files during an overwrite install.
; Ensure the running app is closed (and let the user cancel safely) BEFORE
; removing the previous server\node_modules tree, preventing both stale package
; shadowing and destructive cleanup on cancel.
!macro NSIS_HOOK_PREINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  RMDir /r "$INSTDIR\server\node_modules"
!macroend
