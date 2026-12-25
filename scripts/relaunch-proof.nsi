; Only the installer's own relaunch macro, with stand-ins for what electron-builder defines around it.
Unicode true
SilentInstall silent
RequestExecutionLevel user
OutFile "${OUT}"
!include LogicLib.nsh
!addplugindir "${PLUGINS}"
!include "${STDUTILS}"
!define APP_EXECUTABLE_FILENAME "app.exe"
!macro quitSuccess
  SetErrorLevel 0
  Quit
!macroend
!define isForceRun `"1" == "1"`
Var launchLink
!include "${RELAUNCH}"
Section
  StrCpy $INSTDIR "$EXEDIR"
  StrCpy $launchLink "$EXEDIR\normal.cmd"
  SetErrors ; left behind by an earlier step of a real installer
  !insertmacro ORCA_SILENT_ADMINISTRATOR_RELAUNCH
  SetErrorLevel 3
SectionEnd
