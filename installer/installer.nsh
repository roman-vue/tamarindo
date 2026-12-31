# What Tamarindo adds to the installer of electron-builder, in Windows.

!include "getProcessInfo.nsh"
Var pid
!ifndef BUILD_UNINSTALLER
  # Where it is. Empty when there is nothing to report.
  Var installStep
  Var checkRows
  Var checkHelp
  Var checkFailed
  # If the page said that Tamarindo is open.
  Var warnedOpen
  Var windowsVersion
!endif

# The old files, the new ones, and the package while it is opened.
!define NEEDED_MB 1000
!define REPORT_URL "https://github.com/roman-vue/tamarindo/issues/new?template=install-problem.yml"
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
  # Something may be trying to open the empty file, so once may not be enough.
  ${for} $R2 1 50
    ${ifNot} ${FileExists} "${APP_ASIDE}"
      ${exitFor}
    ${endIf}
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Rename "${APP_ASIDE}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${if} ${FileExists} "${APP_ASIDE}"
      Sleep 100
    ${endIf}
  ${next}
  !insertmacro refreshIcons
!macroend

# Windows may have read the icon of the empty file for the shortcuts.
!macro refreshIcons
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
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
  # The page before does not go on without saying it.
  ${GetProcessInfo} 0 $pid $1 $2 $3 $4
  StrCpy $installStep "closing%20Tamarindo"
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
  StrCpy $installStep "changing%20the%20files"
!macroend

# The old version could not be removed. It puts its files back, so it has to start again.
!macro customUnInstallCheck
  ${if} ${Errors}
    DetailPrint "The uninstaller of the old version did not start."
  ${elseIf} $R0 != 0
    !insertmacro bringAppBack
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(oldVersionStays)" /SD IDOK
    SetErrorLevel 2
    Quit
  ${endIf}
!macroend

!macro customInstall
  # Only there when the old uninstaller did not run.
  Delete "${APP_ASIDE}"
  !insertmacro refreshIcons
  StrCpy $installStep ""
!macroend

# --- The pages

!macro customInstallMode
  # No question: it is always for this user.
  StrCpy $isForceCurrentInstall "1"
!macroend

# One line for each check. MARK is a symbol, so it does not depend on a color.
!macro addCheck MARK TEXT
  StrCpy $checkRows "$checkRows${MARK}  ${TEXT}$\r$\n$\r$\n"
!macroend

!macro customWelcomePage
  !include "WinVer.nsh"
  !include "FileFunc.nsh"

  !define MUI_WELCOMEPAGE_TITLE "$(welcomeTitle)"
  !define MUI_WELCOMEPAGE_TEXT "$(welcomeText)"
  !insertmacro MUI_PAGE_WELCOME
  Page custom showChecks leaveChecks

  # Windows does not let anyone write in a program that is open: the app or a bridge.
  Function isOpen
    StrCpy $2 "0"
    ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ClearErrors
      FileOpen $1 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
      ${if} ${Errors}
        StrCpy $2 "1"
      ${else}
        FileClose $1
      ${endIf}
      ClearErrors
    ${endIf}
    Push $2
  FunctionEnd

  Function runChecks
    Pop $0
    StrCpy $checkRows ""
    StrCpy $checkFailed ""

    ${if} ${AtLeastWin10}
      !insertmacro addCheck "✓" "$(checkWindows)"
    ${else}
      !insertmacro addCheck "✗" "$(checkWindowsBad)"
      StrCpy $checkFailed "the%20version%20of%20Windows"
    ${endIf}

    ${GetRoot} "$INSTDIR" $0
    ClearErrors
    ${DriveSpace} "$0\" "/D=F /S=M" $1
    ${if} ${Errors}
      !insertmacro addCheck "!" "$(checkSpaceUnknown)"
    ${elseIf} $1 >= ${NEEDED_MB}
      !insertmacro addCheck "✓" "$(checkSpace)"
    ${else}
      !insertmacro addCheck "✗" "$(checkSpaceBad)"
      StrCpy $checkFailed "the%20free%20space"
    ${endIf}

    # It writes an empty file and deletes it.
    StrCpy $2 "new"
    ${if} ${FileExists} "$INSTDIR\*.*"
      StrCpy $2 "old"
    ${endIf}
    ClearErrors
    CreateDirectory "$INSTDIR"
    GetTempFileName $1 "$INSTDIR"
    ${if} ${Errors}
      !insertmacro addCheck "✗" "$(checkFolderBad)"
      StrCpy $checkFailed "the%20permission%20to%20write"
    ${else}
      Delete "$1"
      !insertmacro addCheck "✓" "$(checkFolder)"
    ${endIf}
    ${if} $2 == "new"
      RMDir "$INSTDIR"
    ${endIf}

    Call isOpen
    Pop $warnedOpen
    ${if} $warnedOpen == "1"
      !insertmacro addCheck "!" "$(checkOpen)"
    ${endIf}

    GetDlgItem $0 $HWNDPARENT 1
    ${if} $checkFailed == ""
      EnableWindow $0 1
      StrCpy $1 "$(checkGood)"
    ${else}
      EnableWindow $0 0
      StrCpy $1 "$(checkBad)"
    ${endIf}
    ${NSD_SetText} $checkHelp "$checkRows$1"
  FunctionEnd

  # Somebody may have opened it while the page was there.
  Function leaveChecks
    Call isOpen
    Pop $0
    ${if} $0 == "1"
    ${andIf} $warnedOpen != "1"
      Push ""
      Call runChecks
      Abort
    ${endIf}
  FunctionEnd

  Function showChecks
    ${WinVerGetMajor} $R5
    ${WinVerGetMinor} $R6
    ${WinVerGetBuild} $R7
    StrCpy $windowsVersion "$R5.$R6.$R7"
    !insertmacro MUI_HEADER_TEXT "$(checkTitle)" "$(checkSubtitle)"
    nsDialogs::Create 1018
    Pop $0
    ${NSD_CreateLabel} 0 0 100% 104u ""
    Pop $checkHelp
    ${NSD_CreateButton} 0 122u 90u 15u "$(checkAgain)"
    Pop $0
    ${NSD_OnClick} $0 runChecks
    ${NSD_CreateLink} 100u 125u 200u 10u "$(reportProblem)"
    Pop $0
    ${NSD_OnClick} $0 reportFromPage
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(^InstallBtn)"
    Push ""
    Call runChecks
    nsDialogs::Show
  FunctionEnd

  Function reportFromPage
    Pop $0
    StrCpy $installStep "checking%20the%20computer"
    ${if} $checkFailed != ""
      StrCpy $installStep "checking%20$checkFailed"
    ${endIf}
    Call openReport
    StrCpy $installStep ""
  FunctionEnd

  # It only opens the page, with nothing about the user. Sending it is up to them.
  Function openReport
    ExecShell "open" "${REPORT_URL}&version=${VERSION}&system=Windows%20$windowsVersion&step=$installStep"
  FunctionEnd

  # Also after an error of electron-builder itself, which only closes the installer.
  Function .onGUIEnd
    ${if} $installStep != ""
      MessageBox MB_YESNO|MB_ICONQUESTION "$(askReport)" /SD IDNO IDNO skipReport
      Call openReport
      skipReport:
    ${endIf}
  FunctionEnd
!macroend

!macro customPageAfterChangeDir
  !define MUI_FINISHPAGE_TITLE "$(finishTitle)"
  !define MUI_FINISHPAGE_TEXT "$(finishText)"
  !define MUI_FINISHPAGE_RUN_TEXT "$(openTamarindo)"
  !define MUI_FINISHPAGE_LINK "$(reportProblem)"
  !define MUI_FINISHPAGE_LINK_LOCATION "${REPORT_URL}&version=${VERSION}&system=Windows%20$windowsVersion&step=finished"
!macroend

# --- The texts

!macro text NAME ENGLISH SPANISH
  !ifdef LANG_ENGLISH
    LangString ${NAME} ${LANG_ENGLISH} "${ENGLISH}"
  !endif
  !ifdef LANG_SPANISHINTERNATIONAL
    LangString ${NAME} ${LANG_SPANISHINTERNATIONAL} "${SPANISH}"
  !endif
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    !insertmacro text welcomeTitle "Meet Tamarindo, your desktop companion" "Te presento a Tamarindo, tu compañero de escritorio"
    !insertmacro text welcomeText "This installs version ${VERSION}, only for your user. Your notes and settings stay as they are.$\r$\n$\r$\nFirst it checks that your computer is ready." "Se instalará la versión ${VERSION}, solo para tu usuario. Tus notas y ajustes se quedan como están.$\r$\n$\r$\nPrimero se revisa que tu computador esté listo."
    !insertmacro text checkTitle "Is everything ready?" "¿Está todo listo?"
    !insertmacro text checkSubtitle "Nothing has been installed yet." "Todavía no se ha instalado nada."
    !insertmacro text checkWindows "Windows 10 or newer, 64 bits" "Windows 10 o posterior, de 64 bits"
    !insertmacro text checkWindowsBad "Tamarindo needs Windows 10 or newer." "Tamarindo necesita Windows 10 o posterior."
    !insertmacro text checkSpace "Enough free space" "Espacio libre suficiente"
    !insertmacro text checkSpaceBad "It needs ${NEEDED_MB} MB free. Make some space and check again." "Necesita ${NEEDED_MB} MB libres. Libera espacio y revisa otra vez."
    !insertmacro text checkSpaceUnknown "The free space could not be checked. It needs ${NEEDED_MB} MB." "No se pudo revisar el espacio libre. Necesita ${NEEDED_MB} MB."
    !insertmacro text checkFolder "Permission to write in its folder" "Permiso para escribir en su carpeta"
    !insertmacro text checkFolderBad "It cannot write in its folder. Your antivirus may be blocking it." "No puede escribir en su carpeta. Quizá tu antivirus lo bloquea."
    !insertmacro text checkOpen "Tamarindo seems to be open, or your AI is using it. It will be closed to install. Finish your pomodoro first." "Parece que Tamarindo está abierto o que tu IA lo usa. Se cerrará al instalar. Termina antes tu pomodoro."
    !insertmacro text checkGood "Everything is ready." "Todo está listo."
    !insertmacro text checkBad "It cannot be installed yet." "Todavía no se puede instalar."
    !insertmacro text checkAgain "Check again" "Revisar otra vez"
    !insertmacro text oldVersionStays "The version that you had could not be replaced, so it stays as it was, with your notes. Another program may be using its files, like an antivirus. Wait a moment and open the installer again." "No se pudo reemplazar la versión que tenías, así que sigue como estaba, con tus notas. Quizá otro programa usa sus archivos, como un antivirus. Espera un momento y abre otra vez el instalador."
    !insertmacro text finishTitle "Tamarindo is ready" "Tamarindo está listo"
    !insertmacro text finishText "When it opens, it can help you connect your AI. You can also do it later, in Settings." "Al abrirse, te puede ayudar a conectar tu IA. También puedes hacerlo después, en Ajustes."
    !insertmacro text openTamarindo "Open Tamarindo" "Abrir Tamarindo"
    !insertmacro text reportProblem "Report a problem on GitHub (public)" "Reportar un problema en GitHub (público)"
    !insertmacro text askReport "The installation did not finish. Do you want to report the problem?$\r$\n$\r$\nIt opens a page of GitHub with your versions of Tamarindo and Windows and the step that failed. Nothing is sent until you do it. It is public and needs an account." "La instalación no terminó. ¿Quieres reportar el problema?$\r$\n$\r$\nSe abrirá una página de GitHub con tus versiones de Tamarindo y Windows y el paso que falló. No se envía nada hasta que tú lo hagas. Es pública y necesita una cuenta."
  !endif
!macroend
