!macro customInstall
  ; Register Folio.PDF ProgID & Capabilities so Folio can be set as Default PDF Viewer with Folio's icon
  WriteRegStr SHCTX "Software\Classes\Folio.PDF" "" "Folio PDF Document"
  WriteRegStr SHCTX "Software\Classes\Folio.PDF" "FriendlyTypeName" "Folio PDF Document"
  WriteRegStr SHCTX "Software\Classes\Folio.PDF\DefaultIcon" "" "$INSTDIR\Folio.exe,0"
  WriteRegStr SHCTX "Software\Classes\Folio.PDF\shell\open" "FriendlyAppName" "Folio"
  WriteRegStr SHCTX "Software\Classes\Folio.PDF\shell\open\command" "" '"$INSTDIR\Folio.exe" "%1"'

  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "Folio.PDF" ""

  WriteRegStr SHCTX "Software\Folio\Capabilities" "ApplicationName" "Folio"
  WriteRegStr SHCTX "Software\Folio\Capabilities" "ApplicationDescription" "Folio Offline PDF Reader, Editor & Workbench"
  WriteRegStr SHCTX "Software\Folio\Capabilities\FileAssociations" ".pdf" "Folio.PDF"
  WriteRegStr SHCTX "Software\RegisteredApplications" "Folio" "Software\Folio\Capabilities"

  ; Register cascading "Folio" context menu on all .pdf files (works regardless of default PDF handler)
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio" "MUIVerb" "Folio"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio" "Icon" "$INSTDIR\Folio.exe,0"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio" "SubCommands" ""

  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\01_open" "MUIVerb" "Open & Read PDF"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\01_open" "Icon" "$INSTDIR\Folio.exe,0"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\01_open\command" "" '"$INSTDIR\Folio.exe" --action=read "%1"'

  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\02_summarize" "MUIVerb" "Summarize with Folio"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\02_summarize" "Icon" "$INSTDIR\Folio.exe,0"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\02_summarize\command" "" '"$INSTDIR\Folio.exe" --action=summarize "%1"'

  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\03_ask" "MUIVerb" "Ask in PDF"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\03_ask" "Icon" "$INSTDIR\Folio.exe,0"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\03_ask\command" "" '"$INSTDIR\Folio.exe" --action=ask_pdf "%1"'

  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\04_compress" "MUIVerb" "Compress PDF"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\04_compress" "Icon" "$INSTDIR\Folio.exe,0"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\04_compress\command" "" '"$INSTDIR\Folio.exe" --action=compress "%1"'

  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\05_word" "MUIVerb" "Convert to Word (DOCX)"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\05_word" "Icon" "$INSTDIR\Folio.exe,0"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio\shell\05_word\command" "" '"$INSTDIR\Folio.exe" --action=pdf_to_word "%1"'

  ; Allow Folio Drop LAN discovery & direct transfer silently (no CMD flash) when elevated
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Folio Drop" program="$INSTDIR\Folio.exe"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Folio Drop" dir=in action=allow program="$INSTDIR\Folio.exe" enable=yes profile=any'
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "Software\Classes\Folio.PDF"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "Folio.PDF"
  DeleteRegValue SHCTX "Software\RegisteredApplications" "Folio"
  DeleteRegKey SHCTX "Software\Folio"
  DeleteRegKey SHCTX "Software\Classes\SystemFileAssociations\.pdf\shell\Folio"
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Folio Drop" program="$INSTDIR\Folio.exe"'
!macroend
