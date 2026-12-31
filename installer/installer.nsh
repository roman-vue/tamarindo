# What Tamarindo adds to the installer of electron-builder, in Windows.

!include "getProcessInfo.nsh"
Var pid

!define APP_ASIDE "$INSTDIR\Tamarindo.updating.exe"

# An AI program may open the bridge again at any moment, and Windows does not change
# a program that is open. An open one can have another name, so the installer moves it
# away. The empty file in its place cannot start.
!macro moveAppAside
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${andIfNot} ${FileExists} "${APP_ASIDE}"
    ClearErrors
    Rename "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "${APP_ASIDE}"
    ${ifNot} ${Errors}
      FileOpen $R2 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" w
      FileClose $R2
    ${endIf}
    ClearErrors
  ${endIf}
!macroend

!macro bringAppBack
  StrCpy $R2 0
  # Something may be trying to open the empty file, so once may not be enough.
  ${while} ${FileExists} "${APP_ASIDE}"
  ${andIf} $R2 < 50
    IntOp $R2 $R2 + 1
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Rename "${APP_ASIDE}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${if} ${FileExists} "${APP_ASIDE}"
      Sleep 100
    ${endIf}
  ${endWhile}
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !ifdef BUILD_UNINSTALLER
    !insertmacro _CHECK_APP_RUNNING
  !else
    !insertmacro closeAppToUpdate
  !endif
!macroend

!macro closeAppToUpdate
  ${GetProcessInfo} 0 $pid $1 $2 $3 $4
  !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
  ${if} $R0 == 0
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK closeApp
    Quit
  ${endIf}

  closeApp:
  DetailPrint "$(appClosing)"
  !insertmacro moveAppAside
  StrCpy $R1 0
  ${do}
    IntOp $R1 $R1 + 1
    # What runs from the folder of Tamarindo. Without PowerShell, by its name.
    !insertmacro KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 1
    Sleep 500
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 != 0
      ${exitDo}
    ${endIf}
    ${if} $R1 >= 5
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY tryAgain
      !insertmacro bringAppBack
      SetErrorLevel 2
      Quit
      tryAgain:
      StrCpy $R1 0
    ${endIf}
  ${loop}
!macroend

# The old version could not be removed. It puts its files back, so it has to start again.
!macro customUnInstallCheck
  ${if} ${Errors}
    DetailPrint "The uninstaller of the old version did not start."
  ${elseIf} $R0 != 0
    !insertmacro bringAppBack
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    SetErrorLevel 2
    Quit
  ${endIf}
!macroend

!macro customInstall
  # Only there when the old uninstaller did not run.
  Delete "${APP_ASIDE}"
!macroend
