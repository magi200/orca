; ExecShellAsUser always drops administrator rights. An app that had them left a terminal service whose
; pipe refuses an app without them, so an update of that app reopens it with the installer's own rights.
; Sync the flag with KEEP_ADMINISTRATOR_ARG in src/main/updater/lifecycle/windows-administrator-update.ts.
!macro ORCA_START_APP TARGET ARGS
  ${StdUtils.TestParameter} $0 "orca-keep-administrator"
  ${if} $0 == "true"
    Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" ${ARGS}'
  ${else}
    ${StdUtils.ExecShellAsUser} $0 "${TARGET}" "open" "${ARGS}"
  ${endIf}
!macroend

; electron-builder's silent relaunch follows customInstall and cannot be replaced, so go first.
!macro ORCA_SILENT_ADMINISTRATOR_RELAUNCH
  ${StdUtils.TestParameter} $0 "orca-keep-administrator"
  ${if} $0 == "true"
  ${andIf} ${Silent}
  ${andIf} ${isForceRun}
    !insertmacro ORCA_START_APP "$launchLink" "--updated"
    !insertmacro quitSuccess
  ${endIf}
!macroend
