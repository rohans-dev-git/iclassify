!macro customInstall
  WriteRegStr HKCU "Software\Classes\Directory\shell\iClassify" "" "Open with iClassify"
  WriteRegStr HKCU "Software\Classes\Directory\shell\iClassify" "Icon" "$INSTDIR\iClassify.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\shell\iClassify\command" "" '"$INSTDIR\iClassify.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\iClassify" "" "Open with iClassify"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\iClassify" "Icon" "$INSTDIR\iClassify.exe,0"
  WriteRegStr HKCU "Software\Classes\Directory\Background\shell\iClassify\command" "" '"$INSTDIR\iClassify.exe" "%V"'

  WriteRegStr HKCU "Software\Classes\Drive\shell\iClassify" "" "Open with iClassify"
  WriteRegStr HKCU "Software\Classes\Drive\shell\iClassify" "Icon" "$INSTDIR\iClassify.exe,0"
  WriteRegStr HKCU "Software\Classes\Drive\shell\iClassify\command" "" '"$INSTDIR\iClassify.exe" "%1"'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\Directory\shell\iClassify"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\iClassify"
  DeleteRegKey HKCU "Software\Classes\Drive\shell\iClassify"
!macroend
