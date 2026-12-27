; Runs once the app's own files are in place. Soloist is fetched from Spotify's
; own distribution by the app's own code, so the installer and first launch
; cannot drift. A machine that is offline at install time is not a failure:
; the app runs the same fetch the first time it opens.
!macro NSIS_HOOK_POSTINSTALL
  ExecWait '"$INSTDIR\cassette.exe" --install-soloist'
!macroend
