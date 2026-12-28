; Read by the installer that Tauri makes (bundle.windows.nsis.installerHooks), before its own parts.

!define GAMEINSTALLER "${__FILEDIR__}"
Var GameCheck
Var GameTries

; Both run right before Tauri looks for a running game.
!macro NSIS_HOOK_PREINSTALL
  !include "${GAMEINSTALLER}\close-game.nsh"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !include "${GAMEINSTALLER}\close-game.nsh"
!macroend
