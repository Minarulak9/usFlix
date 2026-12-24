; The UsFlix setup program. tools/build-setup.mjs draws the pictures, builds the small part in
; pictures.c and then compiles this. It installs for one Windows account, without administrator
; rights and without a connection. A new version is copied next to the old one first, so that the
; old one stays whole until everything is there.
Unicode true
ManifestDPIAware true
ManifestSupportedOS Win10
RequestExecutionLevel user
!ifdef FAST
  SetCompress off
!else
  SetCompressor /SOLID lzma
  SetCompressorDictSize 32
!endif
Name "UsFlix"
Caption "UsFlix Setup"
BrandingText " "
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\UsFlix"
InstallDirRegKey HKCU "Software\UsFlix" "Folder"
Icon "${ROOT}/app/icons/icon.ico"
UninstallIcon "${ROOT}/app/icons/icon.ico"
!addplugindir "${PICTURES}"
XPStyle on
ShowInstDetails hide
InstProgressFlags smooth
InstallColors BBB6C2 1A181E
ShowUninstDetails nevershow
AutoCloseWindow true
AllowSkipFiles off

VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "UsFlix"
VIAddVersionKey ProductVersion "${VERSION}"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey FileDescription "UsFlix Setup"
VIAddVersionKey CompanyName "Minarul Hoque"
VIAddVersionKey LegalCopyright "© 2026 Minarul Hoque"

!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh
!include WinVer.nsh
!include x64.nsh
!include FileFunc.nsh

!define PANEL 141218
!define INK FFF9FB
!define MUTED BBB6C2
!define ROSE FF91A9
!define MINT 95EAC8
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\UsFlix"
!define STARTUP "Software\Microsoft\Windows\CurrentVersion\Run"
!define STARTUP_OFF "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"
!define WEBVIEW "Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Var Scale ; Dots per inch, one of the five sizes the pictures are drawn in
Var TitleFont
Var BodyFont
Var BoldFont
Var TinyFont
Var X
Var Y
Var W
Var H
Var Go ; The extra page a link asked for
Var Agreed ; This version of the terms was accepted before
Var Agree
Var Update ; UsFlix is already installed here
Var OnDesktop
Var Startup
Var Box1
Var Box2
Var Title
Var Intro
Var Percent
Var Mark1
Var Mark2
Var Mark3
Var Mark4
Var Row1
Var Row2
Var Row3
Var Row4
Var MarkWait
Var MarkNow
Var MarkDone
Var MarkStop
Var Step
Var Why ; What went wrong, in words that help
Var Tries

; ---------------------------------------------------------------- Drawing

!macro Sized to from
  IntOp ${to} ${from} * $Scale
  IntOp ${to} ${to} / 96
!macroend
!macro Place handle x y w h
  !insertmacro Sized $X ${x}
  !insertmacro Sized $Y ${y}
  !insertmacro Sized $W ${w}
  !insertmacro Sized $H ${h}
  System::Call 'user32::SetWindowPos(p ${handle}, p 0, i $X, i $Y, i $W, i $H, i 0x14)'
!macroend
!define Place "!insertmacro Place"

!macro Font to pixels weight
  !insertmacro Sized $0 ${pixels}
  IntOp $0 0 - $0 ; The height of the letters alone
  System::Call 'gdi32::CreateFont(i r0, i 0, i 0, i 0, i ${weight}, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, t "Segoe UI") p .s'
  Pop ${to}
!macroend

!macro Child result class style parent
  System::Call 'user32::CreateWindowEx(i 0, t "${class}", t "", i ${style}, i 0, i 0, i 0, i 0, p ${parent}, p 0, p 0, p 0) p .s'
  Pop ${result}
!macroend
!macro Strip parent x y w h
  !insertmacro Child $6 "STATIC" 0x54000000 ${parent}
  SetCtlColors $6 ${PANEL} ${PANEL}
  System::Call 'user32::SetWindowPos(p r6, p 0, i ${x}, i ${y}, i ${w}, i ${h}, i 0x10)'
!macroend

; Puts a drawn picture for each state on a real button. Its text stays for screen readers.
!macro Picture parent id name w
  GetDlgItem $0 ${parent} ${id}
  !insertmacro Sized $W ${w}
  !insertmacro Sized $H 46
  System::Call 'comctl32::ImageList_LoadImage(p 0, t "$PLUGINSDIR\${name}$Scale.bmp", i $W, i 0, i -1, i 0, i 0x2010) p .r1'
  System::Call '*(p r1, i 0, i 0, i 0, i 0, i 4) p .r2'
  SendMessage $0 0x1602 0 $2 ; BCM_SETIMAGELIST
  System::Free $2
!macroend
!macro Skin parent id name x y w
  !insertmacro Picture ${parent} ${id} ${name} ${w}
  !insertmacro Sized $X ${x}
  !insertmacro Sized $Y ${y}
  ; The picture already shows the words. Windows' own copy is made tiny and moved to the bottom
  ; edge, which is covered below. Screen readers still find it.
  System::Call 'user32::GetWindowLong(p r0, i -16) i .r2'
  IntOp $2 $2 | 0x04000900 ; BS_LEFT, BS_BOTTOM and WS_CLIPSIBLINGS
  System::Call 'user32::SetWindowLong(p r0, i -16, i r2)'
  SendMessage $0 ${WM_SETFONT} $TinyFont 0
  ; The button is 6 pixels larger on each side. Thin strips over its edges hide Windows' frame.
  IntOp $X $X - 6
  IntOp $Y $Y - 6
  IntOp $3 $W + 12
  IntOp $4 $H + 12
  System::Call 'user32::SetWindowPos(p r0, p 0, i $X, i $Y, i r3, i r4, i 0x14)'
  !insertmacro Strip ${parent} $X $Y $3 6
  !insertmacro Strip ${parent} $X $Y 6 $4
  IntOp $5 $Y + $H
  IntOp $5 $5 + 6
  !insertmacro Strip ${parent} $X $5 $3 6
  IntOp $5 $X + $W
  IntOp $5 $5 + 6
  !insertmacro Strip ${parent} $5 $Y 6 $4
!macroend
; Sets the words and the picture of one of the three buttons at the bottom.
!macro Button id name w text
  !insertmacro Picture $HWNDPARENT ${id} ${name} ${w}
  SendMessage $0 ${WM_SETTEXT} 0 "STR:${text}"
!macroend
!define Button "!insertmacro Button"

!macro Label x y w h font color text
  ${NSD_CreateLabel} 0 0 10 10 "${text}"
  Pop $0
  ${Place} $0 ${x} ${y} ${w} ${h}
  SendMessage $0 ${WM_SETFONT} ${font} 1
  SetCtlColors $0 ${color} ${PANEL}
!macroend
!define Label "!insertmacro Label"
!macro Link x y w text function
  ${NSD_CreateLink} 0 0 10 10 "${text}"
  Pop $0
  ${Place} $0 ${x} ${y} ${w} 22
  SendMessage $0 ${WM_SETFONT} $BodyFont 1
  SetCtlColors $0 ${ROSE} ${PANEL}
  ${NSD_OnClick} $0 ${function}
!macroend
!define Link "!insertmacro Link"
!macro Tile name x y size
  ${NSD_CreateBitmap} 0 0 10 10 ""
  Pop $0
  ${Place} $0 ${x} ${y} ${size} ${size}
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\icon-${name}$Scale.bmp", i 0, i 0, i 0, i 0x10) p .r1'
  SendMessage $0 ${STM_SETIMAGE} ${IMAGE_BITMAP} $1
!macroend
!macro Fact icon y title text
  !insertmacro Tile ${icon} 42 ${y} 44
  !define /redef /math Y2 ${y} + 22
  ${Label} 102 ${y} 340 22 $BoldFont ${INK} "${title}"
  ${Label} 102 ${Y2} 330 44 $BodyFont ${MUTED} "${text}"
!macroend
!define Fact "!insertmacro Fact"
; Windows ignores the colors of a check box until its theme is removed.
!macro Check to x y w h text
  ${NSD_CreateCheckbox} 0 0 10 10 "${text}"
  Pop ${to}
  ${Place} ${to} ${x} ${y} ${w} ${h}
  SendMessage ${to} ${WM_SETFONT} $BodyFont 1
  System::Call 'uxtheme::SetWindowTheme(p ${to}, w " ", w " ")'
  SetCtlColors ${to} ${INK} ${PANEL}
!macroend
!define Check "!insertmacro Check"

!macro Open
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${Place} $0 535 0 475 510
  SetCtlColors $0 ${INK} ${PANEL}
!macroend
!macro Heading text
  ${Label} 42 62 390 20 $BodyFont ${MUTED} "Windows x64  •  Version ${VERSION}"
  ${Label} 40 86 420 46 $TitleFont ${INK} "${text}"
!macroend

; ---------------------------------------------------------------- Pages

Page custom Welcome WelcomeDone
Page custom Options OptionsDone
Page custom Privacy
Page custom License LicenseDone
Page instfiles "" Installing
Page custom Ready ReadyDone
UninstPage custom un.Confirm un.Confirmed
UninstPage instfiles

!macro Pictures scale
  File "${PICTURES}/art1-${scale}.jpg" "${PICTURES}/art2-${scale}.jpg" "${PICTURES}/art3-${scale}.jpg" "${PICTURES}/art4-${scale}.jpg" "${PICTURES}/*${scale}.bmp"
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "UsFlix needs 64-bit Windows 10 or Windows 11." /SD IDOK
    Quit
  ${EndIf}
  ; Two setups at once would copy over each other.
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "UsFlix-Setup") p .r1 ?e'
  Pop $0
  ${If} $0 = 183
    MessageBox MB_OK|MB_ICONEXCLAMATION "UsFlix Setup is already open." /SD IDOK
    Quit
  ${EndIf}

  ReadRegStr $0 HKCU "Software\UsFlix" "LicenseVersion"
  ${If} $0 == "${TERMS}"
    StrCpy $Agreed 1
  ${EndIf}
  ${GetParameters} $0
  ${If} ${Silent}
  ${AndIf} $Agreed != 1
    ClearErrors
    ${GetOptions} $0 "/AGREE" $1
    ${If} ${Errors}
      ; Without a window nobody can read the terms.
      SetErrorLevel 3
      Quit
    ${EndIf}
  ${EndIf}

  ; An update keeps the choices of last time.
  StrCpy $OnDesktop 1
  ${If} ${FileExists} "$INSTDIR\UsFlix.exe"
    StrCpy $Update 1
    ${IfNot} ${FileExists} "$DESKTOP\UsFlix.lnk"
      StrCpy $OnDesktop 0
    ${EndIf}
  ${EndIf}
  ReadRegStr $0 HKCU "${STARTUP}" "UsFlix"
  ${If} $0 != ""
    StrCpy $Startup 1
  ${EndIf}
  ${If} ${Silent}
    Return
  ${EndIf}

  ; The window follows the display scaling and the text size of Windows, as far as it fits.
  System::Call 'user32::GetDC(p 0) p .r1'
  System::Call 'gdi32::GetDeviceCaps(p r1, i 88) i .r2'
  System::Call 'user32::ReleaseDC(p 0, p r1)'
  ReadRegDWORD $3 HKCU "Software\Microsoft\Accessibility" "TextScaleFactor"
  ${If} $3 > 100
    IntOp $2 $2 * $3
    IntOp $2 $2 / 100
  ${EndIf}
  System::Call 'user32::GetSystemMetrics(i 16) i .r4' ; The screen without the taskbar
  System::Call 'user32::GetSystemMetrics(i 17) i .r5'
  StrCpy $Scale 192
  ${Do}
    !insertmacro Sized $W 1010
    !insertmacro Sized $H 594
    ${If} $Scale <= 96
      ${ExitDo}
    ${EndIf}
    ${If} $Scale <= $2
    ${AndIf} $W <= $4
    ${AndIf} $H <= $5
      ${ExitDo}
    ${EndIf}
    IntOp $Scale $Scale - 24
  ${Loop}

  InitPluginsDir
  SetOutPath $PLUGINSDIR
  File "${ROOT}/LICENSE.txt"
  File "${APP}/THIRD-PARTY-NOTICES.txt"
  ${Select} $Scale
    ${Case} 192
      !insertmacro Pictures 192
    ${Case} 168
      !insertmacro Pictures 168
    ${Case} 144
      !insertmacro Pictures 144
    ${Case} 120
      !insertmacro Pictures 120
    ${CaseElse}
      !insertmacro Pictures 96
  ${EndSelect}
FunctionEnd

Function .onGUIInit
  ; Dark title bar, where Windows supports it.
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
  !insertmacro Font $TitleFont 32 600
  !insertmacro Font $BodyFont 14 400
  !insertmacro Font $BoldFont 15 600
  System::Call 'gdi32::CreateFont(i -1, i 0, i 0, i 0, i 400, i 0, i 0, i 0, i 1, i 0, i 0, i 0, i 0, t "Segoe UI") p .s'
  Pop $TinyFont

  ; Size the window so its inside is 1010 x 594.
  !insertmacro Sized $W 1010
  !insertmacro Sized $H 594
  System::Call '*(i 0, i 0, i $W, i $H) p .r1'
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16) i .r2'
  System::Call 'user32::AdjustWindowRect(p r1, i r2, i 0)'
  System::Call '*$1(i .r3, i .r4, i .r5, i .r6)'
  System::Free $1
  IntOp $W $5 - $3
  IntOp $H $6 - $4
  System::Call 'user32::GetSystemMetrics(i 16) i .r3'
  System::Call 'user32::GetSystemMetrics(i 17) i .r4'
  IntOp $X $3 - $W
  IntOp $X $X / 2
  IntOp $Y $4 - $H
  IntOp $Y $Y / 2
  ${If} $Y < 0
    StrCpy $Y 0
  ${EndIf}
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i $X, i $Y, i $W, i $H, i 0x14)'
  SetCtlColors $HWNDPARENT ${INK} ${PANEL}

  ; The design has none of the standard frame's lines, headings and icon.
  StrCpy $0 0
  ${Do}
    FindWindow $0 "Static" "" $HWNDPARENT $0
    ${If} $0 = 0
      ${ExitDo}
    ${EndIf}
    ShowWindow $0 ${SW_HIDE}
  ${Loop}

  GetDlgItem $0 $HWNDPARENT 1018
  ${Place} $0 535 0 475 510
  !insertmacro Skin $HWNDPARENT 1 continue 792 522 176
  !insertmacro Skin $HWNDPARENT 2 cancel 577 522 104
  !insertmacro Skin $HWNDPARENT 3 back 692 522 88
  ; The pictures belong to the window itself, so they stay while the pages change.
  pictures::Start "$PLUGINSDIR" $Scale
FunctionEnd

Function Welcome
  StrCpy $Go ""
  !insertmacro Open
  ${If} $Update = 1
    !insertmacro Heading "Update UsFlix"
  ${Else}
    !insertmacro Heading "Install UsFlix"
  ${EndIf}
  ${Fact} lock 160 "Private rooms" "Friends join with your invitation link and a separate four-digit PIN."
  ${Fact} folder 240 "You choose what to share" "Downloads are off by default. Share only the movie you select."
  ${Fact} camera 320 "Calls are optional" "Your camera and microphone stay off until you turn them on."
  ${Link} 42 412 130 "Install options" ShowOptions
  ${Link} 192 412 200 "Privacy and permissions" ShowPrivacy
  ${Label} 42 466 390 22 $BodyFont ${MUTED} "Created by Minarul Hoque"
  ${If} $Agreed = 1
    ${Button} 1 install 176 "&Install UsFlix"
  ${Else}
    ${Button} 1 continue 176 "&Continue"
  ${EndIf}
  ${Button} 2 cancel 104 "Cancel"
  nsDialogs::Show
FunctionEnd
Function ShowOptions
  Pop $0
  StrCpy $Go options
  SendMessage $HWNDPARENT 0x408 1 0
FunctionEnd
Function ShowPrivacy
  Pop $0
  StrCpy $Go privacy
  SendMessage $HWNDPARENT 0x408 1 0
FunctionEnd
Function WelcomeDone
  ${If} $Go == ""
  ${AndIf} $Agreed = 1
    Call CanStart
  ${EndIf}
FunctionEnd

Function Options
  ${If} $Go != options
    Abort
  ${EndIf}
  !insertmacro Open
  !insertmacro Heading "Install options"
  ${Label} 42 160 390 22 $BoldFont ${INK} "Only for your Windows account"
  ${Label} 42 184 400 44 $BodyFont ${MUTED} "$INSTDIR"
  ${Check} $Box1 42 252 390 26 "  Put a shortcut on the desktop"
  ${NSD_SetState} $Box1 $OnDesktop
  ${Check} $Box2 42 292 390 26 "  Start with Windows"
  ${NSD_SetState} $Box2 $Startup
  ${Label} 61 320 380 66 $BodyFont ${MUTED} "UsFlix then waits next to the clock. It never opens a room by itself. You can change this there at any time."
  ${NSD_OnBack} OptionsBack
  Call OwnButton
  nsDialogs::Show
FunctionEnd
Function OptionsDone
  ${NSD_GetState} $Box1 $OnDesktop
  ${NSD_GetState} $Box2 $Startup
  ${If} $Agreed = 1
    Call CanStart
  ${EndIf}
FunctionEnd
Function OptionsBack
  ${NSD_GetState} $Box1 $OnDesktop
  ${NSD_GetState} $Box2 $Startup
FunctionEnd
Function OwnButton
  ${If} $Agreed = 1
    ${Button} 1 install 176 "&Install UsFlix"
  ${Else}
    ${Button} 1 continue 176 "&Continue"
  ${EndIf}
  ${Button} 2 cancel 104 "Cancel"
FunctionEnd

Function Privacy
  ${If} $Go != privacy
    Abort
  ${EndIf}
  !insertmacro Open
  !insertmacro Heading "Privacy"
  ${Label} 42 160 390 22 $BoldFont ${INK} "During setup"
  ${Label} 42 184 390 44 $BodyFont ${MUTED} "No camera, microphone, movie or ngrok key is needed. Setup sends nothing anywhere."
  ${Label} 42 246 390 22 $BoldFont ${INK} "When you host"
  ${Label} 42 270 390 88 $BodyFont ${MUTED} "Your room link and controls use ngrok, with your own account. Your key stays protected on this PC. People you invite can keep copies of files you share."
  ${Label} 42 372 390 22 $BoldFont ${INK} "When you watch"
  ${Label} 42 396 390 66 $BodyFont ${MUTED} "Direct transfers and calls depend on your network. Neither starts without your action."
  Call OwnButton
  nsDialogs::Show
FunctionEnd

Function License
  ${If} $Agreed = 1
    Abort
  ${EndIf}
  !insertmacro Open
  !insertmacro Heading "License"
  ${Label} 42 134 400 22 $BodyFont ${MUTED} "Free for personal use. Created by Minarul Hoque."
  nsDialogs::CreateControl EDIT ${WS_VISIBLE}|${WS_CHILD}|${WS_TABSTOP}|${WS_VSCROLL}|${ES_MULTILINE}|${ES_READONLY} 0 0 0 10 10 ""
  Pop $1
  ${Place} $1 42 166 400 230
  SendMessage $1 ${WM_SETFONT} $BodyFont 1
  SendMessage $1 ${EM_SETLIMITTEXT} 0 0
  SetCtlColors $1 ${INK} 201E24
  System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_Explorer", p 0)'
  FileOpen $2 "$PLUGINSDIR\LICENSE.txt" r
  ${Do}
    ClearErrors
    FileRead $2 $3
    ${If} ${Errors}
      ${ExitDo}
    ${EndIf}
    ${Do}
      StrCpy $4 $3 1 -1
      ${If} $4 == "$\r"
      ${OrIf} $4 == "$\n"
        StrCpy $3 $3 -1
      ${Else}
        ${ExitDo}
      ${EndIf}
    ${Loop}
    SendMessage $1 ${EM_SETSEL} -1 -1
    SendMessage $1 ${EM_REPLACESEL} 0 "STR:$3$\r$\n"
  ${Loop}
  FileClose $2
  SendMessage $1 ${EM_SETSEL} 0 0
  SendMessage $1 ${EM_SCROLLCARET} 0 0
  ${Link} 42 408 180 "Licenses of other parts" ShowNotices
  ${Link} 236 408 120 "Save a copy" SaveTerms
  ${Check} $Agree 42 444 390 28 "  I agree to the license terms"
  ${NSD_OnClick} $Agree Agreeing
  ${Button} 1 install 176 "&Install UsFlix"
  EnableWindow $0 0
  ${Button} 2 decline 104 "Decline"
  nsDialogs::Show
FunctionEnd
Function Agreeing
  Pop $0
  ${NSD_GetState} $Agree $1
  GetDlgItem $0 $HWNDPARENT 1
  EnableWindow $0 $1
FunctionEnd
Function ShowNotices
  Pop $0
  Exec '"$WINDIR\notepad.exe" "$PLUGINSDIR\THIRD-PARTY-NOTICES.txt"'
FunctionEnd
Function SaveTerms
  Pop $0
  nsDialogs::SelectFileDialog save "$DOCUMENTS\UsFlix license.txt" "Text|*.txt"
  Pop $0
  ${If} $0 != ""
    ClearErrors
    CopyFiles /SILENT "$PLUGINSDIR\LICENSE.txt" "$0"
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONEXCLAMATION "The text could not be saved there. Choose another folder."
    ${EndIf}
  ${EndIf}
FunctionEnd
Function LicenseDone
  ${NSD_GetState} $Agree $0
  ${If} $0 <> ${BST_CHECKED}
    Abort
  ${EndIf}
  Call CanStart
FunctionEnd

; ---------------------------------------------------------------- Before copying

; Files of a running program cannot be replaced. Nobody's movie is ended without asking.
!macro InUse
  StrCpy $R0 0
  !insertmacro Try "$INSTDIR\UsFlix.exe"
  !insertmacro Try "$INSTDIR\runtime\node.exe"
  !insertmacro Try "$INSTDIR\runtime\dist\bin\usflix-helper.exe"
!macroend
!macro Try file
  ${If} ${FileExists} "${file}"
    ClearErrors
    FileOpen $R1 "${file}" a
    ${If} ${Errors}
      StrCpy $R0 1
    ${Else}
      FileClose $R1
    ${EndIf}
  ${EndIf}
!macroend

Function CanStart
  ${Do}
    !insertmacro InUse
    ${If} $R0 = 0
      ${ExitDo}
    ${EndIf}
    ${If} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "UsFlix is still open. Right-click its icon next to the clock and choose Exit. Then choose Retry." /SD IDCANCEL IDCANCEL`
      Abort
    ${EndIf}
  ${Loop}
  ; The new version needs its full size, also next to an old one.
  StrCpy $0 $INSTDIR 3
  System::Call 'kernel32::GetDiskFreeSpaceEx(t r0, *l .r1, p 0, p 0) i .r2'
  System::Int64Op $1 / 1048576
  Pop $1
  ${If} $2 <> 0
  ${AndIf} $1 < ${NEEDED}
    MessageBox MB_OK|MB_ICONEXCLAMATION "UsFlix needs ${NEEDED} MB of free space on drive $0 There are $1 MB left." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------- Copying

!macro Mark to name
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\mark-${name}$Scale.bmp", i 0, i 0, i 0, i 0x10) p .s'
  Pop ${to}
!macroend
!macro Row n y text
  !insertmacro Child $Mark${n} "STATIC" 0x5000000E $R9
  ${Place} $Mark${n} 42 ${y} 22 22
  SendMessage $Mark${n} ${STM_SETIMAGE} ${IMAGE_BITMAP} $MarkWait
  !insertmacro Child $Row${n} "STATIC" 0x50000000 $R9
  ${Place} $Row${n} 76 ${y} 340 22
  SendMessage $Row${n} ${WM_SETFONT} $BodyFont 1
  SetCtlColors $Row${n} ${MUTED} ${PANEL}
  SendMessage $Row${n} ${WM_SETTEXT} 0 "STR:${text}"
!macroend
!macro Text to x y w h font color text
  !insertmacro Child ${to} "STATIC" 0x50000000 $R9
  ${Place} ${to} ${x} ${y} ${w} ${h}
  SendMessage ${to} ${WM_SETFONT} ${font} 1
  SetCtlColors ${to} ${color} ${PANEL}
  SendMessage ${to} ${WM_SETTEXT} 0 "STR:${text}"
!macroend

Function Installing
  GetDlgItem $0 $HWNDPARENT 1
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
  FindWindow $R9 "#32770" "" $HWNDPARENT
  ${Place} $R9 535 0 475 510
  SetCtlColors $R9 ${INK} ${PANEL}
  GetDlgItem $0 $R9 1031 ; The standard icon
  ShowWindow $0 ${SW_HIDE}
  !insertmacro Text $2 42 62 390 20 $BodyFont ${MUTED} "Windows x64  •  Version ${VERSION}"
  !insertmacro Text $Title 40 86 420 46 $TitleFont ${INK} "Installing UsFlix"
  !insertmacro Text $Intro 42 134 400 36 $BodyFont ${MUTED} "Keep this window open while setup finishes."
  GetDlgItem $0 $R9 1006
  ${Place} $0 42 176 320 22
  SendMessage $0 ${WM_SETFONT} $BoldFont 1
  SetCtlColors $0 ${INK} ${PANEL}
  !insertmacro Child $Percent "STATIC" 0x50000002 $R9 ; Right-aligned
  ${Place} $Percent 372 176 70 22
  SendMessage $Percent ${WM_SETFONT} $BoldFont 1
  SetCtlColors $Percent ${ROSE} ${PANEL}
  GetDlgItem $0 $R9 1004
  ${Place} $0 42 206 400 8
  System::Call 'uxtheme::SetWindowTheme(p r0, w " ", w " ")'
  System::Call 'user32::GetWindowLong(p r0, i -20) i .r2'
  IntOp $2 $2 & 0xFFFDFFFF ; Without the sunken edge
  System::Call 'user32::SetWindowLong(p r0, i -20, i r2)'
  System::Call 'user32::SetWindowPos(p r0, p 0, i 0, i 0, i 0, i 0, i 0x37)'
  SendMessage $0 0x409 0 0xA991FF
  SendMessage $0 0x2001 0 0x382E33
  !insertmacro Mark $MarkWait wait
  !insertmacro Mark $MarkNow now
  !insertmacro Mark $MarkDone done
  !insertmacro Mark $MarkStop stop
  !insertmacro Row 1 238 "Application files"
  !insertmacro Row 2 272 "Local movie player"
  !insertmacro Row 3 306 "Room controls"
  !insertmacro Row 4 340 "Windows integration"
  ; The list of files, for those who want to see it
  GetDlgItem $0 $R9 1016
  ${Place} $0 42 380 400 122
  SendMessage $0 ${WM_SETFONT} $BodyFont 1
  GetDlgItem $0 $R9 1027
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Details"
  !insertmacro Skin $R9 1027 details 338 440 104
  ${Button} 2 cancel 104 "Cancel"
  EnableWindow $0 1
  GetDlgItem $0 $R9 1004
  GetFunctionAddress $2 Failed
  pictures::Run $0 $Percent $2
  pictures::Show 2
  ; Windows shows the Back button again at the end, so it moves out of sight.
  GetDlgItem $0 $HWNDPARENT 3
  System::Call 'user32::SetWindowPos(p r0, p 0, i -999, i 0, i 0, i 0, i 0x15)'
FunctionEnd

!macro Stop function
  ${IfNot} ${Silent}
    pictures::${function}
    Pop $0
    ${If} $0 = 1
      StrCpy $Why "Setup was stopped. "
      Abort
    ${EndIf}
  ${EndIf}
  ; Calling the pictures part forgets this setting.
  SetDetailsPrint listonly
!macroend
; Ends the last step of the list and begins the next one.
!macro Step n text
  !insertmacro Stop Stopped
  ${IfNot} ${Silent}
    !if ${n} > 1
      !define /redef /math LAST ${n} - 1
      SendMessage $Mark${LAST} ${STM_SETIMAGE} ${IMAGE_BITMAP} $MarkDone
    !endif
    SendMessage $Mark${n} ${STM_SETIMAGE} ${IMAGE_BITMAP} $MarkNow
    SetCtlColors $Row${n} ${INK} ${PANEL}
    System::Call 'user32::InvalidateRect(p $Row${n}, p 0, i 1)'
    StrCpy $Step ${n}
  ${EndIf}
  SetDetailsPrint both
  DetailPrint "${text}"
  SetDetailsPrint listonly
!macroend

; Moves one file or folder. A virus scanner may still hold a new file for a moment.
Function Move ; from $R2 to $R3
  StrCpy $Tries 0
  ${Do}
    ClearErrors
    Rename "$R2" "$R3"
    ${IfNot} ${Errors}
      Return
    ${EndIf}
    IntOp $Tries $Tries + 1
    ${If} $Tries > 40
      SetErrors
      Return
    ${EndIf}
    Sleep 250
  ${Loop}
FunctionEnd

!macro EachPart do
  !insertmacro ${do} "UsFlix.exe"
  !insertmacro ${do} "WebView2Loader.dll"
  !insertmacro ${do} "LICENSE.txt"
  !insertmacro ${do} "THIRD-PARTY-NOTICES.txt"
  !insertmacro ${do} "Uninstall.exe"
  !insertmacro ${do} "runtime"
!macroend
!macro Aside part
  ${If} $R4 = 0
  ${AndIf} ${FileExists} "$INSTDIR\${part}"
    StrCpy $R2 "$INSTDIR\${part}"
    StrCpy $R3 "$INSTDIR\previous\${part}"
    Call Move
    ${If} ${Errors}
      StrCpy $R4 1
    ${EndIf}
  ${EndIf}
!macroend
!macro Into part
  ${If} $R4 = 0
  ${AndIf} ${FileExists} "$INSTDIR\next\${part}"
    StrCpy $R2 "$INSTDIR\next\${part}"
    StrCpy $R3 "$INSTDIR\${part}"
    Call Move
    ${If} ${Errors}
      StrCpy $R4 1
    ${EndIf}
  ${EndIf}
!macroend
!macro Remove part
  ${If} ${FileExists} "$INSTDIR\${part}\*.*"
    RMDir /r "$INSTDIR\${part}"
  ${Else}
    Delete "$INSTDIR\${part}"
  ${EndIf}
!macroend
!macro Return part
  ${If} ${FileExists} "$INSTDIR\previous\${part}"
    !insertmacro Remove "${part}"
    Rename "$INSTDIR\previous\${part}" "$INSTDIR\${part}"
  ${ElseIf} $Update != 1
    !insertmacro Remove "${part}"
  ${EndIf}
!macroend

; Leaves the folder as it was before.
Function TidyUp
  SetOutPath $TEMP
  ${If} ${FileExists} "$INSTDIR\previous\*.*"
  ${OrIf} $R4 = 1
    !insertmacro EachPart Return
    RMDir "$INSTDIR\previous"
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\next\*.*"
    RMDir /r "$INSTDIR\next"
  ${EndIf}
  RMDir "$INSTDIR"
FunctionEnd

Section
  StrCpy $R4 0
  StrCpy $Why "Some files could not be copied. "
  ${If} ${Silent}
    !insertmacro InUse
    ${If} $R0 = 1
      SetErrorLevel 4
      Abort
    ${EndIf}
  ${EndIf}
  SetDetailsPrint listonly
  ; What an interrupted setup left behind
  Call TidyUp

  !insertmacro Step 1 "Copying the app"
  ClearErrors
  SetOutPath "$INSTDIR\next"
  ${If} ${Errors}
    StrCpy $Why "The folder $INSTDIR could not be made. "
    Abort
  ${EndIf}
  File "${APP}/*.*"
  WriteUninstaller "$INSTDIR\next\Uninstall.exe"

  !insertmacro Step 2 "Setting up the player"
  SetOutPath "$INSTDIR\next\runtime"
  File "${APP}/runtime/*.*"
  File /r /x bin "${APP}/runtime/dist"

  !insertmacro Step 3 "Setting up the room"
  SetOutPath "$INSTDIR\next\runtime\dist\bin"
  File "${APP}/runtime/dist/bin/*.*"
  SetOutPath "$INSTDIR\next\runtime\node_modules"
  ; One line for each package, and a look at the Cancel button after each
  !include "${PICTURES}/packages.nsh"
  ${If} ${Errors}
    Abort
  ${EndIf}

  !insertmacro Step 4 "Finishing"
  !insertmacro Stop Finish
  ; Windows does not move a folder that is in use as the current one.
  SetOutPath "$INSTDIR"
  CreateDirectory "$INSTDIR\previous"
  !insertmacro EachPart Aside
  !insertmacro EachPart Into
  ${If} $R4 = 1
    StrCpy $Why "Another program is using the files of UsFlix. Close it, or restart the PC, and run setup again. "
    Abort
  ${EndIf}
  RMDir /r "$INSTDIR\previous"
  RMDir /r "$INSTDIR\next"

  ; With the program folder, so Windows always finds the files next to it.
  CreateShortcut "$SMPROGRAMS\UsFlix.lnk" "$INSTDIR\UsFlix.exe"
  ${If} $OnDesktop = 1
    CreateShortcut "$DESKTOP\UsFlix.lnk" "$INSTDIR\UsFlix.exe"
  ${Else}
    Delete "$DESKTOP\UsFlix.lnk"
  ${EndIf}
  ; The same entry that "Start with Windows" in the app uses.
  ${If} $Startup = 1
    WriteRegStr HKCU "${STARTUP}" "UsFlix" '"$INSTDIR\UsFlix.exe" --quiet'
  ${Else}
    DeleteRegValue HKCU "${STARTUP}" "UsFlix"
  ${EndIf}

  ; Kept only on this PC: which terms were accepted, and when.
  WriteRegStr HKCU "Software\UsFlix" "Folder" "$INSTDIR"
  ${If} $Agreed != 1
    System::Call '*(&i2, &i2, &i2, &i2, &i2, &i2, &i2, &i2) p .r1'
    System::Call 'kernel32::GetSystemTime(p r1)'
    System::Call '*$1(&i2 .r2, &i2 .r3, &i2, &i2 .r4, &i2 .r5, &i2 .r6, &i2 .r7, &i2)'
    System::Free $1
    IntFmt $3 "%02d" $3
    IntFmt $4 "%02d" $4
    IntFmt $5 "%02d" $5
    IntFmt $6 "%02d" $6
    IntFmt $7 "%02d" $7
    WriteRegStr HKCU "Software\UsFlix" "LicenseVersion" "${TERMS}"
    WriteRegStr HKCU "Software\UsFlix" "LicenseAccepted" "$2-$3-$4T$5:$6:$7Z"
  ${EndIf}

  ; The entry in the Windows list of apps
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "UsFlix"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "Minarul Hoque"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\UsFlix.exe"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" ${KILOBYTES}
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  ${IfNot} ${Silent}
    SendMessage $Mark4 ${STM_SETIMAGE} ${IMAGE_BITMAP} $MarkDone
  ${EndIf}
SectionEnd

Function .onInstFailed
  ${If} ${Silent}
    Call TidyUp
  ${EndIf}
FunctionEnd
Function Failed
  SendMessage $Title ${WM_SETTEXT} 0 "STR:Tidying up"
  Call TidyUp
  pictures::Rest
  SendMessage $Title ${WM_SETTEXT} 0 "STR:Not installed"
  ${If} $Update = 1
    StrCpy $0 "The version you had is still there and works."
  ${Else}
    StrCpy $0 "Nothing was left on this PC."
  ${EndIf}
  ${Place} $Intro 42 134 400 88
  SendMessage $Intro ${WM_SETTEXT} 0 "STR:$Why$0"
  FindWindow $1 "#32770" "" $HWNDPARENT
  GetDlgItem $0 $1 1006
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $1 1004
  ShowWindow $0 ${SW_HIDE}
  ShowWindow $Percent ${SW_HIDE}
  ${Select} $Step
    ${Case} 1
      StrCpy $0 $Mark1
    ${Case} 2
      StrCpy $0 $Mark2
    ${Case} 3
      StrCpy $0 $Mark3
    ${CaseElse}
      StrCpy $0 $Mark4
  ${EndSelect}
  SendMessage $0 ${STM_SETIMAGE} ${IMAGE_BITMAP} $MarkStop
  ${Button} 2 close 104 "Close"
  EnableWindow $0 1
  System::Call 'user32::SetFocus(p r0)'
FunctionEnd

Function .onInstSuccess
  ${IfNot} ${Silent}
    pictures::Rest
  ${EndIf}
FunctionEnd

; ---------------------------------------------------------------- The end

Function Ready
  pictures::Rest
  pictures::Show 1
  !insertmacro Open
  ${Label} 42 40 390 20 $BodyFont ${MUTED} "Windows x64  •  Version ${VERSION}"
  !insertmacro Tile done 42 72 60
  ${Label} 40 144 420 46 $TitleFont ${INK} "UsFlix is ready"
  ${Label} 42 194 390 44 $BodyFont ${MUTED} "Open the app to join a friend or host your first movie night."
  ${Fact} people 254 "Joining a friend?" "All you need is their link and room PIN."
  ${Fact} lock 326 "Hosting a room?" "Connect your own ngrok account when you’re ready to invite friends."
  ; Windows 11 and most of Windows 10 have it already.
  SetRegView 32
  ReadRegStr $1 HKLM "SOFTWARE\${WEBVIEW}" "pv"
  SetRegView lastused
  ${If} $1 == ""
    ReadRegStr $1 HKCU "Software\${WEBVIEW}" "pv"
  ${EndIf}
  ${If} $1 == ""
  ${OrIf} $1 == "0.0.0.0"
    ${Label} 42 404 400 44 $BodyFont ${INK} "This PC still needs WebView2, a free part of Windows from Microsoft."
    ${Link} 42 446 300 "Get WebView2 from Microsoft" GetWebView
  ${Else}
    ${Label} 42 466 390 22 $BodyFont ${MUTED} "Created by Minarul Hoque"
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
  ${Button} 2 close 104 "Close"
  EnableWindow $0 1
  ${Button} 1 open 176 "&Open UsFlix"
  ShowWindow $0 ${SW_SHOW}
  EnableWindow $0 1
  nsDialogs::Show
FunctionEnd
Function GetWebView
  Pop $0
  ExecShell open "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
FunctionEnd
Function ReadyDone
  SetOutPath "$INSTDIR"
  Exec '"$INSTDIR\UsFlix.exe"'
FunctionEnd

; ---------------------------------------------------------------- Uninstall

Var Data

Function un.onInit
  ${Do}
    !insertmacro InUse
    ${If} $R0 = 0
      ${ExitDo}
    ${EndIf}
    ${If} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "UsFlix is still open. Right-click its icon next to the clock and choose Exit. Then choose Retry." /SD IDCANCEL IDCANCEL`
      SetErrorLevel 4
      Quit
    ${EndIf}
  ${Loop}
FunctionEnd
Function un.Confirm
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 24u "This removes UsFlix from this PC. Your movies, and everything you downloaded, stay where they are."
  Pop $0
  ${NSD_CreateCheckbox} 0 34u 100% 12u "Also remove my UsFlix data"
  Pop $Data
  ${NSD_CreateLabel} 12u 48u 95% 24u "Saved places in movies, your own GIFs, and the protected ngrok key. This cannot be undone."
  Pop $0
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:&Uninstall"
  nsDialogs::Show
FunctionEnd
Function un.Confirmed
  ${NSD_GetState} $Data $Data
FunctionEnd

Section Uninstall
  SetOutPath $TEMP
  ; Only what setup created. Anything else in the folder stays.
  !insertmacro EachPart Remove
  ${If} ${FileExists} "$INSTDIR\next\*.*"
    RMDir /r "$INSTDIR\next"
  ${EndIf}
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\UsFlix.lnk"
  Delete "$DESKTOP\UsFlix.lnk"
  DeleteRegValue HKCU "${STARTUP}" "UsFlix"
  DeleteRegValue HKCU "${STARTUP_OFF}" "UsFlix"
  DeleteRegKey HKCU "${UNINSTALL}"
  DeleteRegKey HKCU "Software\UsFlix"
  ${If} $Data = 1
    RMDir /r "$LOCALAPPDATA\UsFlix"
    RMDir /r "$LOCALAPPDATA\app.usflix.desktop"
  ${EndIf}
SectionEnd
