Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "Sections.nsh"
!include "WordFunc.nsh"

!ifndef EMBED_DACLOCK
  !define EMBED_DACLOCK "1"
!endif
!ifndef INCLUDE_NCM_BRIDGE
  !define INCLUDE_NCM_BRIDGE "1"
!endif
!ifndef APP_VERSION
  !define APP_VERSION "0.6.4"
!endif
!ifndef DACLOCK_VERSION
  !define DACLOCK_VERSION "0.2.3"
!endif
!ifndef BUNDLED_PLUGINS_VERSION
  !define BUNDLED_PLUGINS_VERSION "1.2.0"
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

!if "${EMBED_DACLOCK}" == "1"
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION RunOptionalDacLockInstaller
  !define MUI_FINISHPAGE_RUN_TEXT "安装 DacLock v${DACLOCK_VERSION} 音频直通"
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION LaunchBitAriaAfterFinish
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "完成后立即启动 BitAria"
!else
  !define MUI_FINISHPAGE_RUN "$INSTDIR\bitaria.exe"
  !define MUI_FINISHPAGE_RUN_TEXT "立即启动 BitAria"
!endif

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!if "${EMBED_DACLOCK}" == "1"
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW OnFinishPageShow
!endif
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

!if "${EMBED_DACLOCK}" == "1"
Function OnFinishPageShow
  ClearErrors
  ReadRegStr $0 HKLM "Software\DacLock" "Version"
  ${If} $0 == ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\DacLock" "DisplayVersion"
  ${EndIf}
  ${If} $0 == ""
    SetRegView 64
    ReadRegStr $0 HKLM "Software\DacLock" "Version"
    ${If} $0 == ""
      ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\DacLock" "DisplayVersion"
    ${EndIf}
    SetRegView 32
  ${EndIf}
  ${If} $0 != ""
    ${VersionCompare} "$0" "${DACLOCK_VERSION}" $1
    ${If} $1 == 0
    ${OrIf} $1 == 1
      ${NSD_Uncheck} $mui.FinishPage.Run
      ${NSD_SetText} $mui.FinishPage.Run "重装 DacLock（已装 v$0）"
    ${Else}
      ${NSD_SetText} $mui.FinishPage.Run "升级 DacLock 至 v${DACLOCK_VERSION}"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function RunOptionalDacLockInstaller
  IfFileExists "$PLUGINSDIR\daclock\DacLock-setup.exe" 0 +3
    ExecWait '"$PLUGINSDIR\daclock\DacLock-setup.exe"'
    WriteRegStr HKLM "Software\BitAria" "DacLockInstalled" "1"
FunctionEnd

Function LaunchBitAriaAfterFinish
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\bitaria.exe"'
FunctionEnd
!endif

Section "BitAria 播放器主程序（必选）" SecCore
  SectionIn RO
  SetOutPath "$INSTDIR"
  !insertmacro KillProcessByName "bitaria.exe"
  !insertmacro KillProcessByName "bitaria-ncm-bridge.exe"
  File "${STAGE_DIR}\bitaria.exe"
  Delete "$INSTDIR\bitaria-ncm-bridge.exe"
  RMDir /r "$INSTDIR\bundled-providers"
  RMDir /r "$INSTDIR\bundled-skins"
  RMDir /r "$INSTDIR\bundled-features"
  File "${STAGE_DIR}\LICENSE"
  File "${STAGE_DIR}\THIRD_PARTY_LICENSES_FFMPEG_LGPL.txt"

  SetShellVarContext current
  RMDir /r "$APPDATA\BitAria\plugins\skins\official.abyss-aurora"
  RMDir /r "$APPDATA\BitAria\plugins\skins\official.kyoto-crimson"
  RMDir /r "$APPDATA\BitAria\plugins\skins\official.editorial-cream"
  SetOutPath "$INSTDIR"

!if "${EMBED_DACLOCK}" == "1"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\daclock"
  File "${STAGE_DIR}\daclock\DacLock-setup.exe"
  SetOutPath "$INSTDIR"
!endif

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

!if "${INCLUDE_NCM_BRIDGE}" == "1"
Section "安装官方默认插件（网易云 / QQ 音乐 / 听歌效率助手）" SecDefaultPlugins
  SetShellVarContext current
  CreateDirectory "$APPDATA\BitAria\plugins\providers\netease"
  SetOutPath "$APPDATA\BitAria\plugins\providers\netease"
  File /r "${STAGE_DIR}\bundled-providers\netease\*.*"
  CreateDirectory "$APPDATA\BitAria\plugins\providers\qqmusic"
  SetOutPath "$APPDATA\BitAria\plugins\providers\qqmusic"
  File /r "${STAGE_DIR}\bundled-providers\qqmusic\*.*"
  CreateDirectory "$APPDATA\BitAria\plugins\features"
  SetOutPath "$APPDATA\BitAria\plugins\features"
  File /r "${STAGE_DIR}\bundled-features\*.*"
  WriteRegStr HKLM "Software\BitAria" "BundledPluginsVersion" "${BUNDLED_PLUGINS_VERSION}"
  SetOutPath "$INSTDIR"
SectionEnd

Function .onInit
  ClearErrors
  ReadRegStr $0 HKLM "Software\BitAria" "InstallDir"
  ReadRegStr $1 HKLM "Software\BitAria" "BundledPluginsVersion"
  ${If} $0 == ""
    SetRegView 64
    ReadRegStr $0 HKLM "Software\BitAria" "InstallDir"
    ReadRegStr $1 HKLM "Software\BitAria" "BundledPluginsVersion"
    SetRegView 32
  ${EndIf}
  ${If} $0 != ""
    ${If} $1 != ""
      ${VersionCompare} "$1" "${BUNDLED_PLUGINS_VERSION}" $2
      ${If} $2 == 2
        !insertmacro SelectSection ${SecDefaultPlugins}
        SectionSetText ${SecDefaultPlugins} "更新官方默认插件至 v${BUNDLED_PLUGINS_VERSION}（当前 v$1）"
      ${Else}
        !insertmacro UnselectSection ${SecDefaultPlugins}
        SectionSetText ${SecDefaultPlugins} "重装官方默认插件（已是 v$1，默认保留现有插件）"
      ${EndIf}
    ${Else}
      !insertmacro UnselectSection ${SecDefaultPlugins}
      SectionSetText ${SecDefaultPlugins} "重装官方默认插件（默认不勾选，保留现有插件）"
    ${EndIf}
  ${EndIf}
FunctionEnd
!endif

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecCore} "安装或升级 BitAria 播放器主程序，不修改你已安装的插件与本地配置。"
!if "${INCLUDE_NCM_BRIDGE}" == "1"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDefaultPlugins} "首次安装或内置插件有新版时默认勾选；日常重装/升级主程序时默认不勾选，保留你现有的插件库与版本。"
!endif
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
  RMDir /r "$INSTDIR\bundled-providers"
  RMDir /r "$INSTDIR\bundled-skins"
  RMDir /r "$INSTDIR\bundled-features"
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
