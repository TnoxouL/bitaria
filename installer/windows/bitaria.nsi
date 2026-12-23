Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "0.1.0-beta.2"
!endif
!ifndef STAGE_DIR
  !define STAGE_DIR "..\..\dist\installer-stage"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "..\..\dist\release\BitAria-${APP_VERSION}-windows-x64-setup.exe"
!endif
!ifndef ICON_PATH
  !define ICON_PATH "..\..\apps\desktop\src-tauri\icons\icon.ico"
!endif

Name "BitAria ${APP_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$PROGRAMFILES64\BitAria"
InstallDirRegKey HKLM "Software\BitAria" "InstallDir"
RequestExecutionLevel admin
SetCompressor /SOLID lzma

!define MUI_ICON "${ICON_PATH}"
!define MUI_UNICON "${ICON_PATH}"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_SMALLDESC
!define MUI_FINISHPAGE_RUN "$INSTDIR\bitaria.exe"
!define MUI_FINISHPAGE_RUN_TEXT "立即启动 BitAria"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_COMPONENTS
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"

Section "BitAria 播放器主程序（必选）" SecCore
  SectionIn RO
  SetOutPath "$INSTDIR"
  nsExec::ExecToLog 'taskkill /F /IM bitaria.exe'
  nsExec::ExecToLog 'taskkill /F /IM bitaria-ncm-bridge.exe'
  File "${STAGE_DIR}\bitaria.exe"
  File "${STAGE_DIR}\bitaria-ncm-bridge.exe"
  File "${STAGE_DIR}\LICENSE"
  File "${STAGE_DIR}\THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"

  CreateDirectory "$SMPROGRAMS\BitAria"
  CreateShortcut "$SMPROGRAMS\BitAria\BitAria.lnk" "$INSTDIR\bitaria.exe" "" "$INSTDIR\bitaria.exe" 0
  CreateShortcut "$SMPROGRAMS\BitAria\卸载 BitAria.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\BitAria.lnk" "$INSTDIR\bitaria.exe" "" "$INSTDIR\bitaria.exe" 0

  WriteRegStr HKLM "Software\BitAria" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "DisplayName" "BitAria"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "Publisher" "BitAria"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "DisplayIcon" "$INSTDIR\bitaria.exe"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "NoModify" 1
  WriteRegDWORD HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "NoRepair" 1

  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd

Section "DacLock 后台音频直通引擎（推荐）" SecDacLock
  SetOutPath "$INSTDIR\daclock"
  nsExec::ExecToLog 'taskkill /F /IM daclock.exe'
  File "${STAGE_DIR}\daclock\daclock.exe"
  WriteRegStr HKLM "Software\BitAria" "DacLockInstalled" "1"
SectionEnd

Section "VB-Cable 虚拟声卡驱动（自动检测安装）" SecVirtualAudio
  DetailPrint "正在检测系统虚拟声卡状态..."
  nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Get-PnpDevice -FriendlyName *VB-Audio* -ErrorAction SilentlyContinue) { Write-Output FOUND; exit 0 }; try { $$zip = Join-Path $$env:TEMP VBCABLE_Driver_Pack45.zip; $$dir = Join-Path $$env:TEMP VBCABLE_Setup; Invoke-WebRequest -Uri https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip -OutFile $$zip -TimeoutSec 25 -UseBasicParsing; Expand-Archive -Path $$zip -DestinationPath $$dir -Force; $$exe = Join-Path $$dir VBCABLE_Setup_x64.exe; if (Test-Path $$exe) { Start-Process -FilePath $$exe -ArgumentList \"-i -h\" -Wait -NoNewWindow } } catch { Write-Output SKIPPED }"'
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecCore} "安装 BitAria 高解析度音乐播放器主程序与曲库桥接服务。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDacLock} "内置纯后台无托盘 DacLock 独占音频直通引擎，支持动态采样率锁频。"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecVirtualAudio} "若系统尚未安装 VB-Cable 虚拟声卡，自动下载并静默部署，保证独占直通时系统音共存。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "un.BitAria 播放器主程序（必选）" UnSecCore
  SectionIn RO
  nsExec::ExecToLog 'taskkill /F /IM bitaria.exe'
  nsExec::ExecToLog 'taskkill /F /IM bitaria-ncm-bridge.exe'
  Delete "$DESKTOP\BitAria.lnk"
  Delete "$SMPROGRAMS\BitAria\BitAria.lnk"
  Delete "$SMPROGRAMS\BitAria\卸载 BitAria.lnk"
  RMDir "$SMPROGRAMS\BitAria"
  Delete "$INSTDIR\bitaria.exe"
  Delete "$INSTDIR\bitaria-ncm-bridge.exe"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria"
  DeleteRegValue HKLM "Software\BitAria" "InstallDir"
SectionEnd

Section /o "un.同时卸载 DacLock 后台音频引擎" UnSecDacLock
  nsExec::ExecToLog 'taskkill /F /IM daclock.exe'
  Delete "$INSTDIR\daclock\daclock.exe"
  RMDir "$INSTDIR\daclock"
  DeleteRegValue HKLM "Software\BitAria" "DacLockInstalled"
SectionEnd

Section -un.Cleanup
  RMDir "$INSTDIR"
  DeleteRegKey /ifempty HKLM "Software\BitAria"
SectionEnd

!insertmacro MUI_UNFUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${UnSecCore} "移除 BitAria 主程序与桌面/开始菜单快捷方式（默认保留本地配置与已下载音乐）。"
  !insertmacro MUI_DESCRIPTION_TEXT ${UnSecDacLock} "勾选后一并移除 DacLock 后台音频直通引擎；若你还在用其他播放器搭配 DacLock，可保持不勾选以保留。"
!insertmacro MUI_UNFUNCTION_DESCRIPTION_END
