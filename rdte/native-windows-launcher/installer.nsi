; Copyright 2026 SemperSupra contributors. GPL-3.0-or-later.
Unicode true
!include "MUI2.nsh"
Name "OXCE Signal Frontier — strategic preview"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\SemperSupra\OXCE-SignalFrontier"
InstallDirRegKey HKCU "Software\SemperSupra\OXCE-SignalFrontier" "InstallPath"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Install the native stock engine, ModLab and Signal Frontier strategic preview for your Windows account.$\r$\n$\r$\nThe first mission is unavailable in this build. Saved games and diagnostics are stored separately and remain after uninstall.$\r$\n$\r$\nThis unsigned candidate does not include original retail game assets."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${STAGE}\LICENSE.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Launcher.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Signal Frontier launcher"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Native strategic preview"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "${STAGE}\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\OXCE Signal Frontier"
  CreateShortCut "$SMPROGRAMS\OXCE Signal Frontier\Signal Frontier.lnk" "$INSTDIR\Launcher.exe" "--variant stock"
  CreateShortCut "$SMPROGRAMS\OXCE Signal Frontier\ModLab.lnk" "$INSTDIR\Launcher.exe" "--variant modlab"
  CreateShortCut "$DESKTOP\Signal Frontier.lnk" "$INSTDIR\Launcher.exe"
  WriteRegStr HKCU "Software\SemperSupra\OXCE-SignalFrontier" "InstallPath" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier" "DisplayName" "OXCE Signal Frontier strategic preview"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier" "DisplayVersion" "0.1.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier" "Publisher" "SemperSupra"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\OXCE Signal Frontier\Signal Frontier.lnk"
  Delete "$SMPROGRAMS\OXCE Signal Frontier\ModLab.lnk"
  RMDir "$SMPROGRAMS\OXCE Signal Frontier"
  Delete "$DESKTOP\Signal Frontier.lnk"
  DeleteRegKey HKCU "Software\SemperSupra\OXCE-SignalFrontier"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier"
  ; Generated exact file deletions; never recursively delete an arbitrary install folder.
  !include "${UNINSTALL_FILES}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  ; No save, configuration, import or diagnostics path is removed.
SectionEnd
