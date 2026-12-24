; A prototype that answers one question: how close can a plain NSIS setup come to the approved
; design before WebView2 is available? It writes only to its own folder and never to the registry.
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
!ifdef SMALL
  SetCompressor /SOLID lzma
!else
  SetCompressor zlib
!endif
Name "UsFlix"
Caption "UsFlix Setup"
BrandingText " "
OutFile "${OUT}\UsFlix-Setup-prototype.exe"
InstallDir "$TEMP\UsFlix prototype"
XPStyle on
ShowInstDetails nevershow
AutoCloseWindow true

!include nsDialogs.nsh
!include LogicLib.nsh
!include WinMessages.nsh

!define PANEL 141218
!define INK FFF9FB
!define MUTED BBB6C2
!define ROSE FF91A9
!define MINT 95EAC8

Var Scale ; Dots per inch
Var ButtonScale ; The largest drawn size that fits this screen
Var Art
Var Line1
Var Line2
Var Text
Var HeadFont
Var ItalicFont
Var TitleFont
Var BodyFont
Var BoldFont
Var TinyFont
Var X
Var Y
Var W
Var H

; Turns the design's sizes into real pixels for this screen.
!macro Place handle x y w h
  IntOp $X ${x} * $Scale
  IntOp $X $X / 96
  IntOp $Y ${y} * $Scale
  IntOp $Y $Y / 96
  IntOp $W ${w} * $Scale
  IntOp $W $W / 96
  IntOp $H ${h} * $Scale
  IntOp $H $H / 96
  System::Call 'user32::SetWindowPos(p ${handle}, p 0, i $X, i $Y, i $W, i $H, i 0x14)'
!macroend
!define Place "!insertmacro Place"

!macro Child result class style parent
  System::Call 'user32::CreateWindowEx(i 0, t "${class}", t "", i ${style}, i 0, i 0, i 0, i 0, p ${parent}, p 0, p 0, p 0) p .s'
  Pop ${result}
!macroend
!macro Strip x y w h
  !insertmacro Child $6 "STATIC" 0x54000000 $HWNDPARENT
  SetCtlColors $6 ${PANEL} ${PANEL}
  System::Call 'user32::SetWindowPos(p r6, p 0, i ${x}, i ${y}, i ${w}, i ${h}, i 0x10)'
!macroend
; Puts a drawn picture for each state on a real button. Its text stays for screen readers.
!macro Picture id name w
  GetDlgItem $0 $HWNDPARENT ${id}
  IntOp $W ${w} * $ButtonScale
  IntOp $W $W / 96
  IntOp $H 46 * $ButtonScale
  IntOp $H $H / 96
  System::Call 'comctl32::ImageList_LoadImage(p 0, t "$PLUGINSDIR\${name}$ButtonScale.bmp", i $W, i 0, i -1, i 0, i 0x2010) p .r1'
  System::Call '*(p r1, i 0, i 0, i 0, i 0, i 4) p .r2'
  SendMessage $0 0x1602 0 $2 ; BCM_SETIMAGELIST
  System::Free $2
!macroend
!macro Skin id name x y w
  !insertmacro Picture ${id} ${name} ${w}
  IntOp $X ${x} * $Scale
  IntOp $X $X / 96
  IntOp $Y ${y} * $Scale
  IntOp $Y $Y / 96
  ; The picture already shows the words. Windows' own copy is made tiny and moved to the bottom
  ; edge, which is covered below. Screen readers still find it.
  System::Call 'user32::GetWindowLong(p r0, i -16) i .r2'
  IntOp $2 $2 | 0x04000900 ; BS_LEFT, BS_BOTTOM and WS_CLIPSIBLINGS
  System::Call 'user32::SetWindowLong(p r0, i -16, i r2)'
  SendMessage $0 ${WM_SETFONT} $TinyFont 0
  ; The button is 6 pixels larger on each side. Thin strips over its edges hide Windows' frame.
  ; Cutting the button to a shape is not enough: Windows paints the frame anyway.
  IntOp $X $X - 6
  IntOp $Y $Y - 6
  IntOp $3 $W + 12
  IntOp $4 $H + 12
  System::Call 'user32::SetWindowPos(p r0, p 0, i $X, i $Y, i r3, i r4, i 0x14)'
  !insertmacro Strip $X $Y $3 6
  !insertmacro Strip $X $Y 6 $4
  IntOp $5 $Y + $H
  IntOp $5 $5 + 6
  !insertmacro Strip $X $5 $3 6
  IntOp $5 $X + $W
  IntOp $5 $5 + 6
  !insertmacro Strip $5 $Y 6 $4
!macroend
!define Skin "!insertmacro Skin"

!macro Slide n first second text
  IntOp $W 535 * $Scale
  IntOp $W $W / 96
  IntOp $H 594 * $Scale
  IntOp $H $H / 96
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\art${n}.bmp", i 0, i $W, i $H, i 0x10) p .r0'
  SendMessage $Art ${STM_SETIMAGE} ${IMAGE_BITMAP} $0 $1
  ${If} $1 <> 0
    System::Call 'gdi32::DeleteObject(p r1)'
  ${EndIf}
  ${NSD_SetText} $Line1 "${first}"
  ${NSD_SetText} $Line2 "${second}"
  ${NSD_SetText} $Text "${text}"
!macroend
!define Slide "!insertmacro Slide"


Page custom Welcome
Page instfiles "" Installing
Page custom Ready
UninstPage instfiles

Function .onInit
  InitPluginsDir
  File "/oname=$PLUGINSDIR\art1.bmp" "${OUT}\art1.bmp"
  File "/oname=$PLUGINSDIR\art2.bmp" "${OUT}\art2.bmp"
  File "/oname=$PLUGINSDIR\art3.bmp" "${OUT}\art3.bmp"
  File "/oname=$PLUGINSDIR\art4.bmp" "${OUT}\art4.bmp"
  SetOutPath $PLUGINSDIR
  File "${OUT}\install*.bmp" "${OUT}\close*.bmp" "${OUT}\cancel*.bmp"
FunctionEnd

Function .onGUIInit
  System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .r0'
  StrCpy $Scale $0
  ${If} $Scale = 0
    StrCpy $Scale 96
  ${EndIf}
  StrCpy $ButtonScale 192
  ${DoWhile} $ButtonScale > $Scale
    IntOp $ButtonScale $ButtonScale - 24
  ${Loop}
  ${If} $ButtonScale < 96
    StrCpy $ButtonScale 96
  ${EndIf}
  ; Dark title bar, where Windows supports it.
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
  CreateFont $HeadFont "Georgia" 26 400
  CreateFont $ItalicFont "Georgia" 26 400 /ITALIC
  CreateFont $TitleFont "Segoe UI" 24 600
  CreateFont $BodyFont "Segoe UI" 10 400
  System::Call 'gdi32::CreateFont(i -1, i 0, i 0, i 0, i 400, i 0, i 0, i 0, i 1, i 0, i 0, i 0, i 0, t "Segoe UI") p .s'
  Pop $TinyFont
  CreateFont $BoldFont "Segoe UI" 11 600

  ; Size the window so its inside is 1010 x 594.
  IntOp $W 1010 * $Scale
  IntOp $W $W / 96
  IntOp $H 594 * $Scale
  IntOp $H $H / 96
  System::Call '*(i 0, i 0, i $W, i $H) p .r1'
  System::Call 'user32::GetWindowLong(p $HWNDPARENT, i -16) i .r2'
  System::Call 'user32::AdjustWindowRect(p r1, i r2, i 0)'
  System::Call '*$1(i .r3, i .r4, i .r5, i .r6)'
  System::Free $1
  IntOp $W $5 - $3
  IntOp $H $6 - $4
  System::Call 'user32::GetSystemMetrics(i 0) i .r3'
  System::Call 'user32::GetSystemMetrics(i 1) i .r4'
  IntOp $X $3 - $W
  IntOp $X $X / 2
  IntOp $Y $4 - $H
  IntOp $Y $Y / 2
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
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}

  ; The picture belongs to the window itself, so it stays while the pages change.
  !insertmacro Child $Art "STATIC" 0x5400000E $HWNDPARENT
  ${Place} $Art 0 0 535 594
  !insertmacro Child $Line1 "STATIC" 0x50000000 $HWNDPARENT
  !insertmacro Child $Line2 "STATIC" 0x50000000 $HWNDPARENT
  !insertmacro Child $Text "STATIC" 0x50000000 $HWNDPARENT
  ${Place} $Line1 0 404 535 58
  ${Place} $Line2 0 462 535 58
  ${Place} $Text 0 520 535 74
  SendMessage $Line1 ${WM_SETFONT} $HeadFont 1
  SendMessage $Line2 ${WM_SETFONT} $ItalicFont 1
  SendMessage $Text ${WM_SETFONT} $BodyFont 1
  SetCtlColors $Line1 FFFAF7 0D0915
  SetCtlColors $Line2 FFB1BF 0D0915
  SetCtlColors $Text F7EFF8 0D0915
  ; Keep the picture from painting over the words.
  System::Call 'user32::SetWindowPos(p $Art, p 1, i 0, i 0, i 0, i 0, i 0x13)'
  ${Slide} 1 "   Movie night," "   from anywhere." "       Watch the same scene at the same time, even when you're miles apart."

  GetDlgItem $0 $HWNDPARENT 1018
  ${Place} $0 535 0 475 510
  ${Skin} 1 install 792 522 176
  ${Skin} 2 cancel 577 522 104
FunctionEnd

!macro Label x y w h font color text
  ${NSD_CreateLabel} 0 0 10 10 "${text}"
  Pop $0
  ${Place} $0 ${x} ${y} ${w} ${h}
  SendMessage $0 ${WM_SETFONT} ${font} 1
  SetCtlColors $0 ${color} ${PANEL}
!macroend
!define Label "!insertmacro Label"
!macro Open
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${Place} $0 535 0 475 510
  SetCtlColors $0 ${INK} ${PANEL}
!macroend

Function Welcome
  !insertmacro Open
  ${Label} 42 62 390 20 $BodyFont ${MUTED} "Windows x64  •  Prototype"
  ${Label} 40 88 400 46 $TitleFont ${INK} "Install UsFlix"
  ${Label} 42 168 390 24 $BoldFont ${INK} "Private rooms"
  ${Label} 42 192 390 44 $BodyFont ${MUTED} "Friends join with your invitation link and a separate four-digit PIN."
  ${Label} 42 254 390 24 $BoldFont ${INK} "You choose what to share"
  ${Label} 42 278 390 44 $BodyFont ${MUTED} "Downloads are off by default. Share only the movie you select."
  ${Label} 42 340 390 24 $BoldFont ${INK} "Calls are optional"
  ${Label} 42 364 390 44 $BodyFont ${MUTED} "Your camera and microphone stay off until you turn them on."
  ${Label} 42 446 390 24 $BodyFont ${MUTED} "Created by Minarul Hoque"
  GetDlgItem $0 $HWNDPARENT 1
  ${NSD_SetText} $0 "&Install UsFlix"
  nsDialogs::Show
FunctionEnd

Function Installing
  ; Nothing to continue with until the files are in place.
  GetDlgItem $0 $HWNDPARENT 1
  ShowWindow $0 ${SW_HIDE}
  FindWindow $1 "#32770" "" $HWNDPARENT
  ${Place} $1 535 0 475 510
  SetCtlColors $1 ${INK} ${PANEL}
  GetDlgItem $0 $1 1006
  ${Place} $0 42 170 390 24
  SendMessage $0 ${WM_SETFONT} $BodyFont 1
  SetCtlColors $0 ${INK} ${PANEL}
  GetDlgItem $0 $1 1004
  ${Place} $0 42 204 390 8
  ; Windows ignores the bar's own colors until its theme is removed.
  System::Call 'uxtheme::SetWindowTheme(p r0, w " ", w " ")'
  SendMessage $0 0x409 0 0xA991FF
  SendMessage $0 0x2001 0 0x382E33
  GetDlgItem $0 $1 1027
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $1 1031 ; The standard installer icon
  ShowWindow $0 ${SW_HIDE}
  ; Setup shows Back again on every page.
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
  !insertmacro Child $2 "STATIC" 0x50000000 $1
  ${Place} $2 40 88 400 46
  SendMessage $2 ${WM_SETFONT} $TitleFont 1
  SetCtlColors $2 ${INK} ${PANEL}
  ${NSD_SetText} $2 "Installing UsFlix"
FunctionEnd

Function Ready
  !insertmacro Picture 1 close 176
  GetDlgItem $0 $HWNDPARENT 1
  ShowWindow $0 ${SW_SHOW}
  GetDlgItem $0 $HWNDPARENT 2
  ShowWindow $0 ${SW_HIDE}
  ${Slide} 1 "   Movie night," "   from anywhere." "       Watch the same scene at the same time, even when you're miles apart."
  !insertmacro Open
  ${Label} 42 62 390 24 $BoldFont ${MINT} "Installed"
  ${Label} 40 88 400 46 $TitleFont ${INK} "UsFlix is ready"
  ${Label} 42 168 390 24 $BoldFont ${INK} "Joining a friend?"
  ${Label} 42 192 390 44 $BodyFont ${MUTED} "All you need is their link and room PIN."
  ${Label} 42 254 390 24 $BoldFont ${INK} "Hosting a room?"
  ${Label} 42 278 390 44 $BodyFont ${MUTED} "Connect your own ngrok account when you're ready to invite friends."
  GetDlgItem $0 $HWNDPARENT 1
  ${NSD_SetText} $0 "&Close"
  nsDialogs::Show
FunctionEnd

; The pictures change with real steps. The script of a page must not run during a section.
Section
  SetOutPath "$INSTDIR"
  DetailPrint "Copying the app"
  File "${APP}\*.*"
  ${IfNot} ${Silent}
    ${Slide} 2 "   An invitation" "   just for friends." "       Share a private link and PIN. Lock the room once everyone is in."
  ${EndIf}
  DetailPrint "Adding the connection"
  File /r "${APP}\node_modules"
  ${IfNot} ${Silent}
    ${Slide} 3 "   Start watching" "   as it downloads." "       On supported devices, play once enough of the movie has buffered."
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall.exe"
SectionEnd

Section Uninstall
  ; Only what setup created. Anything else in the folder stays.
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\usflix-helper.exe"
  Delete "$INSTDIR\smoke.mjs"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR\node_modules\@ngrok"
  RMDir "$INSTDIR\node_modules"
  RMDir "$INSTDIR"
SectionEnd
