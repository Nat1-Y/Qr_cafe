; Installer hooks for the Windows till (bundle.windows.nsis.installerHooks).
;
; Until 0.4.9 the till was installed as "Fikre Kunspagna". From 0.4.10 it is
; "QR Café", which Windows treats as a different app: without this, installing
; or updating would leave the old copy, its shortcuts and its cached Fikre icon
; next to the new one. Sales, pairing and settings are kept: they live under the
; app id (com.nyt.qrcafe), which hasn't changed.

!define OLD_TILL_NAME "Fikre Kunspagna"
!define OLD_TILL_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OLD_TILL_NAME}"

!macro NSIS_HOOK_PREINSTALL
  Push $R8
  Push $R9

  ReadRegStr $R9 HKCU "${OLD_TILL_UNINSTKEY}" "InstallLocation"
  ${If} $R9 != ""
    ; Stored as "C:\...\Fikre Kunspagna" with quotes.
    StrCpy $R8 $R9 1
    ${If} $R8 == '"'
      StrCpy $R9 $R9 -1 1
    ${EndIf}
    ${If} ${FileExists} "$R9\uninstall.exe"
      ; /UPDATE: the old uninstaller must never delete app data.
      ExecWait '"$R9\uninstall.exe" /S /UPDATE _?=$R9'
      Delete "$R9\uninstall.exe"
      RMDir "$R9"
    ${EndIf}
    ${IfNot} ${FileExists} "$R9\*.exe"
      DeleteRegKey HKCU "${OLD_TILL_UNINSTKEY}"
    ${EndIf}
  ${EndIf}

  ; Updating, the old uninstaller leaves its shortcuts: they would point at nothing.
  Delete "$DESKTOP\${OLD_TILL_NAME}.lnk"
  Delete "$SMPROGRAMS\${OLD_TILL_NAME}.lnk"
  Delete "$SMPROGRAMS\${OLD_TILL_NAME}\${OLD_TILL_NAME}.lnk"
  RMDir "$SMPROGRAMS\${OLD_TILL_NAME}"
  Delete "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\${OLD_TILL_NAME}.lnk"

  Pop $R9
  Pop $R8
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Ask Windows to redraw icons, so no shortcut keeps showing a cached old one.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
