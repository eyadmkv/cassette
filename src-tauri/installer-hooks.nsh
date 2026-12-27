; Soloist is Spotify's own playback engine, fetched from Spotify's own
; distribution. The person installing decides whether Cassette gets it, and a
; failure is reported but never stops the install: the app still runs, on
; Spotify's SDK player, and Settings can fetch Soloist later.
!macro NSIS_HOOK_POSTINSTALL
  MessageBox MB_YESNO|MB_ICONQUESTION "Download Spotify Soloist now?$\r$\n$\r$\nSoloist is Spotify's own playback engine for Windows. Cassette uses it so the app plays on its own instead of through Spotify's browser player. Cassette downloads it from Spotify and installs nothing else." /SD IDYES IDYES cassettesoloist_yes IDNO cassettesoloist_no

  cassettesoloist_yes:
    ExecWait '"$INSTDIR\cassette.exe" --install-soloist' $0
    IntCmp $0 0 cassettesoloist_done
    MessageBox MB_OK|MB_ICONEXCLAMATION "Cassette could not download Spotify Soloist. The app is installed and will still run. You can download Soloist from Settings, or from Spotify's Soloist page."
    Goto cassettesoloist_done

  cassettesoloist_no:
    ExecWait '"$INSTDIR\cassette.exe" --decline-soloist'

  cassettesoloist_done:
!macroend
