Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

!ifndef EMBED_DACLOCK
  !define EMBED_DACLOCK "1"
!endif
!ifndef APP_VERSION
  !define APP_VERSION "0.1.0-beta.2"
!endif
!ifndef DACLOCK_VERSION
  !define DACLOCK_VERSION "0.2.0"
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
SetCompressor zlib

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

!macro KillProcessByName EXE_NAME
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  System::Call 'kernel32::CreateToolhelp32Snapshot(i 2, i 0) p.r0'
  ${If} $0 != -1
    System::Call '*(i 556, i 0, i 0, p 0, i 0, i 0, i 0, i 0, i 0, &w260 "") p.r1'
    System::Call 'kernel32::Process32FirstW(p r0, p r1) i.r2'
    ${While} $2 != 0
      System::Call '*$1(i, i, i.r3, p, i, i, i, i, i, &w260 .r4)'
      ${If} $4 == "${EXE_NAME}"
        System::Call 'kernel32::OpenProcess(i 0x00100001, i 0, i r3) p.r5'
        ${If} $5 != 0
          System::Call 'kernel32::TerminateProcess(p r5, i 0)'
          System::Call 'kernel32::WaitForSingleObject(p r5, i 2000)'
          System::Call 'kernel32::CloseHandle(p r5)'
        ${EndIf}
      ${EndIf}
      System::Call 'kernel32::Process32NextW(p r0, p r1) i.r2'
    ${EndWhile}
    System::Free $1
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

Section "BitAria 播放器主程序（必选）" SecCore
  SectionIn RO
  SetOutPath "$INSTDIR"
  !insertmacro KillProcessByName "bitaria.exe"
  !insertmacro KillProcessByName "bitaria-ncm-bridge.exe"
  !insertmacro KillProcessByName "daclock.exe"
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

!if "${EMBED_DACLOCK}" == "1"
Section "DacLock 后台音频直通引擎（推荐）" SecDacLock
  DetailPrint "正在通过 DacLock 官方安装器静默安装 / 升级至 v${DACLOCK_VERSION}..."
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\daclock"
  File "${STAGE_DIR}\daclock\DacLock-setup.exe"
  ExecWait '"$PLUGINSDIR\daclock\DacLock-setup.exe" /S'
  WriteRegStr HKLM "Software\BitAria" "DacLockInstalled" "1"
  ReadRegStr $0 HKLM "Software\DacLock" "InstallDir"
  ${If} $0 != ""
    Exec '"$0\daclock.exe" --background'
  ${EndIf}
SectionEnd
!endif

Section "VB-Cable 虚拟声卡驱动（离线内置）" SecVirtualAudio
  ClearErrors
  ReadRegStr $0 HKLM "SYSTEM\CurrentControlSet\Services\VBAudioVACWDM" "ImagePath"
  ${If} $0 != ""
    DetailPrint "检测到系统已安装 VB-Cable 虚拟声卡，跳过重复部署。"
  ${Else}
    DetailPrint "正在离线部署 VB-Cable 虚拟声卡驱动..."
    InitPluginsDir
    SetOutPath "$PLUGINSDIR\vbcable"
    File /r "${STAGE_DIR}\drivers\vbcable\*.*"
    nsExec::ExecToLog '"$PLUGINSDIR\vbcable\VBCABLE_Setup_x64.exe" -i -h'
  ${EndIf}
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecCore} "安装 BitAria 高解析度音乐播放器主程序与曲库桥接服务。"
!if "${EMBED_DACLOCK}" == "1"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDacLock} "内置纯后台无托盘 DacLock 独占音频直通引擎，支持动态采样率锁频。"
!endif
  !insertmacro MUI_DESCRIPTION_TEXT ${SecVirtualAudio} "安装器离线内置 VB-Cable 虚拟声卡驱动；若系统未安装则自动静默部署，断网亦可一键完成。"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "un.BitAria 播放器主程序（必选）" UnSecCore
  SectionIn RO
  !insertmacro KillProcessByName "bitaria.exe"
  !insertmacro KillProcessByName "bitaria-ncm-bridge.exe"
  Delete "$DESKTOP\BitAria.lnk"
  Delete "$SMPROGRAMS\BitAria\BitAria.lnk"
  Delete "$SMPROGRAMS\BitAria\卸载 BitAria.lnk"
  RMDir "$SMPROGRAMS\BitAria"
  Delete "$INSTDIR\bitaria.exe"
  Delete "$INSTDIR\bitaria-ncm-bridge.exe"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"
  Delete "$INSTDIR\drivers\VBCABLE_Driver_Pack45.zip"
  RMDir "$INSTDIR\drivers"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria"
  DeleteRegValue HKLM "Software\BitAria" "InstallDir"
SectionEnd

Section /o "un.同时卸载 DacLock 后台音频引擎" UnSecDacLock
  ReadRegStr $0 HKLM "Software\DacLock" "InstallDir"
  ${If} $0 != ""
    IfFileExists "$0\Uninstall.exe" 0 +2
      ExecWait '"$0\Uninstall.exe" /S'
  ${EndIf}
  !insertmacro KillProcessByName "daclock.exe"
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
