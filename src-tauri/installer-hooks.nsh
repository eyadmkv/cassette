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

; Soloist is Spotify's own playback engine, fetched from Spotify's own
; distribution. The person installing decides whether Cassette gets it, and a
; failure is reported but never stops the install: the app still runs, on
; Spotify's SDK player, and Settings can fetch Soloist later.
!macro NSIS_HOOK_POSTINSTALL
  ; An update is not a fresh install. Asking again would put a prompt in front
  ; of every passive update, including for people who already said no.
  StrCmp $UpdateMode "1" cassettesoloist_done

  ; A silent install has nobody at the dialog, and silence is not a yes. Nothing
  ; is downloaded and nothing is recorded, so the app asks in Settings later
  ; instead of fetching behind anybody's back.
  IfSilent cassettesoloist_done

  ; No /SD: a default answer here is how a download once happened without
  ; anybody agreeing to it.
  MessageBox MB_YESNO|MB_ICONQUESTION "Download Spotify Soloist now?$\r$\n$\r$\nSoloist is Spotify's own playback engine for Windows. Cassette uses it so the app plays on its own instead of through Spotify's browser player. Cassette downloads it from Spotify and installs nothing else." IDYES cassettesoloist_yes IDNO cassettesoloist_no

  cassettesoloist_yes:
    ClearErrors
    ExecWait '"$INSTDIR\cassette.exe" --install-soloist' $0
    IfErrors cassettesoloist_failed
    IntCmp $0 0 cassettesoloist_done
    Goto cassettesoloist_failed

  cassettesoloist_failed:
    MessageBox MB_OK|MB_ICONEXCLAMATION "Cassette could not download Spotify Soloist. The app is installed and will still run. You can download Soloist from Settings, or from Spotify's Soloist page." /SD IDOK
    Goto cassettesoloist_done

  cassettesoloist_no:
    ; The app records the refusal. If it cannot, write the record here, so a
    ; helper that failed to start cannot turn a refusal into a download later.
    ClearErrors
    ExecWait '"$INSTDIR\cassette.exe" --decline-soloist' $0
    IfErrors cassettesoloist_no_write
    IntCmp $0 0 cassettesoloist_done cassettesoloist_no_write cassettesoloist_no_write

  cassettesoloist_no_write:
    CreateDirectory "$APPDATA\com.eyadmkv.cassette"
    ClearErrors
    FileOpen $9 "$APPDATA\com.eyadmkv.cassette\soloist-download-choice.txt" w
    IfErrors cassettesoloist_done
    FileWrite $9 "declined"
    FileClose $9

  cassettesoloist_done:
!macroend
