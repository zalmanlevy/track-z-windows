; Added to the installer electron-builder makes.
;
; An update fails with "Failed to uninstall old application files" while anything
; of the old version still runs, so all of it is ended first and Windows gets a
; moment to let go of its files (learned in Math Pad X). That nothing was running
; is no error.
!macro customInit
  Push $0
  nsExec::Exec 'taskkill /F /T /IM "Track Z.exe"'
  Pop $0
  Sleep 1500
  Pop $0
!macroend

; Taken off the computer, and not only updated: the link Google comes back to and
; the start with Windows go too.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\trackz"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.zalmanlevy.trackz"
  ${endIf}
!macroend
