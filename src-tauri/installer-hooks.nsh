; Before the template's own check, make sure nothing is holding the app's exe.
; Tauri's template asks the Windows Restart Manager to close it and aborts with
; "close it first" when that fails, which is a dead end for someone whose app
; looks closed already. Give the app a moment to finish exiting, then end it
; ourselves: an install must never stop because of a process nobody can see.
!macro NSIS_HOOK_PREINSTALL
  StrCpy $R9 0
  cassettesoloist_wait:
    ClearErrors
    FileOpen $R8 "$INSTDIR\cassette.exe" a
    IfErrors 0 cassettesoloist_free
    IntOp $R9 $R9 + 1
    IntCmp $R9 8 cassettesoloist_end_it cassettesoloist_sleep cassettesoloist_end_it
  cassettesoloist_sleep:
    Sleep 250
    Goto cassettesoloist_wait
  cassettesoloist_end_it:
    ExecWait '"$SYSDIR\taskkill.exe" /F /IM "cassette.exe"' $R7
    Sleep 500
    Goto cassettesoloist_checked
  cassettesoloist_free:
    FileClose $R8
  cassettesoloist_checked:
!macroend

; Nothing to do after an install: Soloist is dormant, so the installer neither
; asks about it nor fetches it.
!macro NSIS_HOOK_POSTINSTALL
!macroend
