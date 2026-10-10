; The guide is bundled offline and opens in Notepad without an association.
!macro customInstall
  CreateDirectory "$SMPROGRAMS\${MENU_FILENAME}"
  CreateShortcut "$SMPROGRAMS\${MENU_FILENAME}\README-ja.lnk" "$SYSDIR\notepad.exe" '"$INSTDIR\README-ja.txt"'
!macroend

!macro customUnInstall
  Delete "$SMPROGRAMS\${MENU_FILENAME}\README-ja.lnk"
!macroend

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function OpenReadme
    Exec '"$SYSDIR\notepad.exe" "$INSTDIR\README-ja.txt"'
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_RUN_NOTCHECKED
  !define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\README-ja.txt"
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "README（使い方）を開く"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "OpenReadme"
  !insertmacro MUI_PAGE_FINISH
!macroend
