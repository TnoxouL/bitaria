Unicode True
!define MULTIUSER_EXECUTIONLEVEL Highest
!define MULTIUSER_MUI
!define MULTIUSER_INSTALLMODE_COMMANDLINE
!define MULTIUSER_INSTALLMODE_DEFAULT_CURRENTUSER
!define MULTIUSER_INSTALLMODE_INSTDIR "BitAria"
!define MULTIUSER_INSTALLMODE_INSTDIR_REGISTRY_KEY "Software\BitAria"
!define MULTIUSER_INSTALLMODE_INSTDIR_REGISTRY_VALUENAME "InstallDir"
!define MULTIUSER_USE_PROGRAMFILES64
!include "MultiUser.nsh"
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "WordFunc.nsh"

!ifndef EMBED_DACLOCK
  !define EMBED_DACLOCK "1"
!endif
!ifndef APP_VERSION
  !define APP_VERSION "0.6.4"
!endif
!ifndef DACLOCK_VERSION
  !define DACLOCK_VERSION "0.2.3"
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
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipInstallModeIfUpgrade
!insertmacro MULTIUSER_PAGE_INSTALLMODE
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

Var IsExistingInstall

Function .onInit
  StrCpy $IsExistingInstall "0"
  !insertmacro MULTIUSER_INIT

  ClearErrors
  ReadRegStr $R0 HKLM "Software\BitAria" "InstallDir"
  ${If} $R0 == ""
    SetRegView 64
    ReadRegStr $R0 HKLM "Software\BitAria" "InstallDir"
    SetRegView 32
  ${EndIf}
  ${If} $R0 != ""
  ${AndIfNot} ${FileExists} "$R0\bitaria.exe"
    StrCpy $R0 ""
  ${EndIf}

  ReadRegStr $R1 HKCU "Software\BitAria" "InstallDir"
  ${If} $R1 != ""
  ${AndIfNot} ${FileExists} "$R1\bitaria.exe"
    StrCpy $R1 ""
  ${EndIf}

  ${If} $R0 != ""
  ${AndIf} $R1 == ""
    ${If} $MultiUser.Privileges == "Admin"
    ${OrIf} $MultiUser.Privileges == "Power"
      Call MultiUser.InstallMode.AllUsers
      StrCpy $INSTDIR "$R0"
      StrCpy $IsExistingInstall "1"
    ${EndIf}
  ${ElseIf} $R1 != ""
  ${AndIf} $R0 == ""
    Call MultiUser.InstallMode.CurrentUser
    StrCpy $INSTDIR "$R1"
    StrCpy $IsExistingInstall "1"
  ${EndIf}
FunctionEnd

Function SkipInstallModeIfUpgrade
  ${If} $IsExistingInstall == "1"
    Abort
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro MULTIUSER_UNINIT
FunctionEnd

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
  ${If} ${FileExists} "$PLUGINSDIR\daclock\DacLock-setup.exe"
    ExecShell "runas" "$PLUGINSDIR\daclock\DacLock-setup.exe"
    WriteRegStr SHCTX "Software\BitAria" "DacLockInstalled" "1"
  ${EndIf}
FunctionEnd

Function LaunchBitAriaAfterFinish
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\bitaria.exe"'
FunctionEnd
!endif

Section "BitAria 播放器主程序" SecCore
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

  WriteRegStr SHCTX "Software\BitAria" "InstallDir" "$INSTDIR"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "DisplayName" "BitAria"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "Publisher" "BitAria"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "DisplayIcon" "$INSTDIR\bitaria.exe"
  WriteRegStr SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "NoModify" 1
  WriteRegDWORD SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria" "NoRepair" 1

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ${If} ${Silent}
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/LAUNCH" $R1
    ${IfNot} ${Errors}
      Exec '"$INSTDIR\bitaria.exe"'
    ${EndIf}
  ${EndIf}
SectionEnd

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
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\BitAria"
  DeleteRegValue SHCTX "Software\BitAria" "InstallDir"
SectionEnd

Section /o "un.同时卸载 DacLock 后台音频引擎" UnSecDacLock
  ReadRegStr $0 HKLM "Software\DacLock" "InstallDir"
  ${If} $0 != ""
    ${If} ${FileExists} "$0\Uninstall.exe"
      ExecShell "runas" "$0\Uninstall.exe" "/S"
    ${EndIf}
  ${EndIf}
  DeleteRegValue SHCTX "Software\BitAria" "DacLockInstalled"
SectionEnd

Section -un.Cleanup
  RMDir "$INSTDIR"
  DeleteRegKey /ifempty SHCTX "Software\BitAria"
SectionEnd

!insertmacro MUI_UNFUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${UnSecCore} "移除 BitAria 主程序与快捷方式（默认保留本地配置、插件与已下载音乐）。"
  !insertmacro MUI_DESCRIPTION_TEXT ${UnSecDacLock} "勾选后一并移除 DacLock 后台音频直通引擎；若你还在用其他播放器搭配 DacLock，可保持不勾选以保留。"
!insertmacro MUI_UNFUNCTION_DESCRIPTION_END
