; 학교 위젯 설치 스크립트 추가분 (electron-builder가 자동 포함)
; 예전 이름("Google Tasks 위젯")으로 만든 바로가기를 지워 바탕화면에 아이콘이 두 개 생기지 않게 한다.
!macro customInstall
  Delete "$DESKTOP\Google Tasks 위젯.lnk"
  Delete "$SMPROGRAMS\Google Tasks 위젯.lnk"
!macroend