; Takes the place of the check for a running game in Tauri.
;
; Since tauri-bundler 2.10 that check asks Windows which programs have malfuture.exe open and
; ends all of them. That can be a virus scanner, a screen recorder or Explorer, which look at
; the file while the game starts or quits. When the installer may not end one of them, it
; gives up. This one ends only the game, and waits until the others are done.

!macroundef CheckIfAppIsRunning
!macro CheckIfAppIsRunning executablePath productName
  !define UniqueID ${__LINE__}

  nsis_tauri_utils::StrReplace "$(appRunning)" "{{product_name}}" "${productName}"
  Pop $AppRunningMessage
  nsis_tauri_utils::StrReplace "$(appRunningOkKill)" "{{product_name}}" "${productName}"
  Pop $AppRunningPrompt
  nsis_tauri_utils::StrReplace "$(failedToKillApp)" "{{product_name}}" "${productName}"
  Pop $FailedToKillAppMessage

  ; A game that updates itself quits right after it starts the installer. Ten seconds are plenty.
  StrCpy $GameTries 0
  ${Do}
    !insertmacro FindGame
    ${IfThen} $GameCheck <> 0 ${|} ${ExitDo} ${|}
    ${IfThen} $UpdateMode <> 1 ${|} ${ExitDo} ${|}
    Sleep 200
    IntOp $GameTries $GameTries + 1
  ${LoopUntil} $GameTries >= 50

  ${If} $GameCheck = 0
    IfSilent end_game_${UniqueID}
    ${If} $PassiveMode <> 1
      MessageBox MB_OKCANCEL $AppRunningPrompt IDOK end_game_${UniqueID}
      Abort $AppRunningMessage
    ${EndIf}
    end_game_${UniqueID}:
    nsis_tauri_utils::KillProcessCurrentUser "${MAINBINARYNAME}.exe"
    Pop $GameCheck
    ${If} $GameCheck = 1
      ${If} ${Silent}
        !insertmacro WriteErrorToConsole "$AppRunningMessage$\n"
      ${EndIf}
      Abort $FailedToKillAppMessage
    ${EndIf}
  ${EndIf}

  ; A scan of 500 MB takes a while. After a minute the installer says what is wrong and offers
  ; to try again.
  StrCpy $GameTries 0
  ${DoWhile} ${FileExists} "${executablePath}"
    ClearErrors
    FileOpen $GameCheck "${executablePath}" a
    ${IfNot} ${Errors}
      FileClose $GameCheck
      ${ExitDo}
    ${EndIf}
    Sleep 500
    IntOp $GameTries $GameTries + 1
    ${IfThen} $GameTries >= 120 ${|} ${ExitDo} ${|}
  ${Loop}
  ClearErrors

  !undef UniqueID
!macroend

; 0 when the player has the game open.
!ifmacrondef FindGame
  !macro FindGame
    nsis_tauri_utils::FindProcessCurrentUser "${MAINBINARYNAME}.exe"
    Pop $GameCheck
  !macroend
!endif
