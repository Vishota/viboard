; Карточка 046, слово владельца (UD-54): один exe — и portable, и «типа-установка».
; Первый запуск кладёт программу в постоянное место (не во временную папку) и стартует её оттуда; следующие
; запуски мгновенны. Запущенный файл новее установленного — обновляет; старее — просто запускает установленное.
; Пока программа работает, обновление не пропускается молча: новая версия кладётся во временную папку и
; открывается оттуда — она предлагает закрыть работающую и заменить её, после чего открывается из постоянного
; места (UD-68).
; Окно принадлежит постоянному exe, поэтому закрепление в панели задач переживает выход.
; Сборка: desktop/build.mjs (передаёт /D…: VERSION, VER_MAJOR…VER_PATCH, OUT, PAYLOAD, ICON, APP_ID, PUBLISHER).

Unicode true
!include "LogicLib.nsh"
!include "FileFunc.nsh"

Name "viboard"
Icon "${ICON}"
UninstallIcon "${ICON}"
OutFile "${OUT}"
; постоянное место — та же папка, что была у прежнего отдельного установщика
InstallDir "$LOCALAPPDATA\Programs\viboard-desktop"
InstallDirRegKey HKCU "Software\viboard" "InstallDir"
; только для проверки сборки: /DTEST_INSTDIR=<папка> ставит не в профиль пользователя
!ifdef TEST_INSTDIR
  InstallDir "${TEST_INSTDIR}"
!endif
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
CRCCheck on
SetCompressor /SOLID lzma

!define APP_EXE "viboard-desktop.exe"
!define UNINST "Uninstall viboard.exe"
!define REG_UNINSTALL_ROOT "Software\Microsoft\Windows\CurrentVersion\Uninstall"
!define REG_UNINST "${REG_UNINSTALL_ROOT}\viboard"
; правило входящего UDP для прямых соединений (p2p) — добавляется один раз на путь установки
!define FW_RULE "viboard-desktop (virunx p2p)"

Section
  ; проверка сборки (/DTEST_INSTDIR) ставит только в свою папку и не трогает систему: запись реестра
  ; InstallDir подменяет каталог, а HKCU и «Пуск» — настоящие (урок 30.11: «изолированный» профиль не спасает)
  !ifdef TEST_INSTDIR
    StrCpy $INSTDIR "${TEST_INSTDIR}"
  !endif
  ; нужно ли ставить или обновлять: установленная версия ниже версии этого файла
  ; (по частям, слева направо: IntOp в NSIS 32-битный, а 64-битной арифметики версия не требует)
  StrCpy $R6 1
  ${If} ${FileExists} "$INSTDIR\${APP_EXE}"
    ; GetDllVersion: старшее слово — major и minor, младшее — build и patch
    ClearErrors
    GetDllVersion "$INSTDIR\${APP_EXE}" $R0 $R1
    ${IfNot} ${Errors}
      IntOp $R8 $R0 >> 16
      IntOp $R9 $R0 & 0xFFFF
      IntOp $R7 $R1 >> 16
      IntOp $R5 $R1 & 0xFFFF
      ${If} $R8 U< ${VER_MAJOR}
        StrCpy $R6 1
      ${ElseIf} $R8 U> ${VER_MAJOR}
        StrCpy $R6 0
      ${ElseIf} $R9 U< ${VER_MINOR}
        StrCpy $R6 1
      ${ElseIf} $R9 U> ${VER_MINOR}
        StrCpy $R6 0
      ${ElseIf} $R7 U< ${VER_BUILD}
        StrCpy $R6 1
      ${ElseIf} $R7 U> ${VER_BUILD}
        StrCpy $R6 0
      ${ElseIf} $R5 U< ${VER_PATCH}
        StrCpy $R6 1
      ${Else}
        StrCpy $R6 0
      ${EndIf}
    ${EndIf}
  ${EndIf}

  ${If} $R6 == 1
    ; $R8 — программа из папки установки работает и держит файлы (UD-68). Выше в ней лежала старшая часть
    ; версии, поэтому сначала 0: иначе установленная 1.x выглядела бы запущенной.
    StrCpy $R8 0
    ; Запущенная программа держит свой exe: открыть его на запись нельзя (INVALID_HANDLE_VALUE = -1).
    ${If} ${FileExists} "$INSTDIR\${APP_EXE}"
      System::Call 'kernel32::CreateFileW(w "$INSTDIR\${APP_EXE}", i 0x40000000, i 0, i 0, i 3, i 0, i 0) i.R7'
      ${If} $R7 == -1
        StrCpy $R8 1
      ${EndIf}
      System::Call 'kernel32::CloseHandle(i R7)'
    ${EndIf}
  ${EndIf}

  ${If} $R6 == 1
    ; Куда класть новую версию: в постоянное место, а пока программа работает — во временную папку (UD-68).
    ; Лаунчер открывает её оттуда, и она предлагает закрыть работающую и заменить её; пропустить обновление
    ; молча нельзя — владелец увидел бы старую версию и не узнал бы почему.
    StrCpy $R9 "$INSTDIR"
    StrCpy $R7 1
    ${If} $R8 == 1
      StrCpy $R9 "$TEMP\viboard-desktop-update"
      RMDir /r "$R9"
      ; не убралась — в ней ещё работает временная копия (обновление отложили): открываем её, не трогая файлы
      ${If} ${FileExists} "$R9\${APP_EXE}"
        StrCpy $R7 0
      ${EndIf}
    ${EndIf}
    ${If} $R7 == 1
      RMDir /r "$R9"
      SetOutPath "$R9"
      File /r "${PAYLOAD}\*.*"
    ${EndIf}
    ${If} $R8 == 1
      ; аргументы файла — как есть; файл-лаунчер — с собой: после замены он же ставит новую версию на место
      ${GetParameters} $R8
      !ifndef TEST_INSTDIR
      Exec '$\"$R9\${APP_EXE}$\" $R8 --replace $\"$INSTDIR$\" --launcher $\"$EXEPATH$\"'
      !endif
      Goto done
    ${EndIf}
    WriteUninstaller "$INSTDIR\${UNINST}"
    !ifndef TEST_INSTDIR
    WriteRegStr HKCU "Software\viboard" "InstallDir" "$INSTDIR"
    WriteRegStr HKCU "${REG_UNINST}" "DisplayName" "viboard"
    WriteRegStr HKCU "${REG_UNINST}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${REG_UNINST}" "Publisher" "${PUBLISHER}"
    WriteRegStr HKCU "${REG_UNINST}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
    WriteRegStr HKCU "${REG_UNINST}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${REG_UNINST}" "UninstallString" '$\"$INSTDIR\${UNINST}$\"'
    WriteRegDWORD HKCU "${REG_UNINST}" "NoModify" 1
    WriteRegDWORD HKCU "${REG_UNINST}" "NoRepair" 1
    ; ярлык в меню «Пуск»: программу, лежащую постоянно, должно быть можно найти и удалить из системы
    CreateShortcut "$SMPROGRAMS\viboard.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
    WinShell::SetLnkAUMI "$SMPROGRAMS\viboard.lnk" "${APP_ID}"
    ; Без правила входящего UDP Windows роняет проверки посетителя из той же Wi-Fi сети, и
    ; соединение идёт через релей. Правило машинное: нужен один ответ Windows (UAC).
    ; Спрашивается один раз на путь установки; отказ запоминается, отмена UAC — нет.
    ReadRegStr $R9 HKCU "Software\viboard" "FirewallRule"
    ${If} $R9 != "declined"
    ${AndIf} $R9 != "$INSTDIR\${APP_EXE}"
      MessageBox MB_YESNO|MB_ICONQUESTION "Для прямой связи с телефоном в одной Wi-Fi сети viboard один раз добавляет себе правило в файрволе Windows (входящий UDP).$\r$\n$\r$\nРазрешить? Windows попросит подтвердить. Без правила соединение идёт через релей." IDYES fw_add IDNO fw_declined
      fw_add:
        ExecShellWait "runas" "netsh.exe" "advfirewall firewall add rule name=$\"${FW_RULE}$\" dir=in action=allow program=$\"$INSTDIR\${APP_EXE}$\" enable=yes protocol=udp profile=private,domain" SW_HIDE
        ${If} $0 == "0"
          WriteRegStr HKCU "Software\viboard" "FirewallRule" "$INSTDIR\${APP_EXE}"
        ${EndIf}
      Goto fw_done
      fw_declined:
        WriteRegStr HKCU "Software\viboard" "FirewallRule" "declined"
      fw_done:
    ${EndIf}
    !endif
  ${EndIf}

  ; аргументы передаются как есть
  !ifndef TEST_INSTDIR
    ${GetParameters} $R9
    Exec '$\"$INSTDIR\${APP_EXE}$\" $R9'
  !endif
  done:
SectionEnd

Section "Uninstall"
  nsExec::Exec 'cmd /c taskkill /F /IM ${APP_EXE}'
  Sleep 700
  !ifndef TEST_INSTDIR
  Delete "$SMPROGRAMS\viboard.lnk"
  DeleteRegKey HKCU "${REG_UNINST}"
  DeleteRegValue HKCU "Software\viboard" "InstallDir"
  ; временная копия, оставшаяся от обновления поверх работающей программы (UD-68)
  RMDir /r "$TEMP\viboard-desktop-update"
  ; правило файрвола машинное — снять его можно только с согласия Windows (UAC)
  ReadRegStr $R9 HKCU "Software\viboard" "FirewallRule"
  ${If} $R9 != ""
  ${AndIf} $R9 != "declined"
    ExecShellWait "runas" "netsh.exe" "advfirewall firewall delete rule name=$\"${FW_RULE}$\" program=$\"$INSTDIR\${APP_EXE}$\"" SW_HIDE
  ${EndIf}
  DeleteRegValue HKCU "Software\viboard" "FirewallRule"
  DeleteRegKey /ifempty HKCU "Software\viboard"
  !endif
  RMDir /r "$INSTDIR"
SectionEnd
