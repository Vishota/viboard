import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Карточка 202 (передача из virunx): правило файрвола лаунчера — системное изменение. Всё, что трогает систему
// (файрвол, реестр, «Пуск»), лежит внутри `!ifndef TEST_INSTDIR … !endif`: тестовая сборка ставит только в свою
// папку — урок 30.11: «изолированный» профиль не спасает. Закреплено статикой по скрипту: сам лаунчер в тестах не запускается.

const script = readFileSync(new URL('../../desktop/launcher.nsi', import.meta.url), 'utf8');

/** Строки скрипта вне охраняемых блоков `!ifndef TEST_INSTDIR … !endif`. */
function outsideTestGuards(text: string): string[] {
  const lines: string[] = [];
  let depth = 0;
  for (const line of text.split('\n')) {
    if (/^\s*!ifndef TEST_INSTDIR\b/u.test(line)) {
      depth++;
      continue;
    }
    if (depth > 0 && /^\s*!endif\b/u.test(line)) {
      depth--;
      continue;
    }
    if (depth === 0) lines.push(line);
  }
  return lines;
}

describe('лаунчер (карточка 202)', () => {
  it('файрвол, реестр и «Пуск» — только внутри охраняемых блоков: тестовая сборка систему не трогает', () => {
    const outside = outsideTestGuards(script).join('\n');
    for (const system of [
      'advfirewall',
      'WriteRegStr',
      'WriteRegDWORD',
      'DeleteRegKey',
      'DeleteRegValue',
      'CreateShortcut',
    ]) {
      expect(script, `${system} есть в скрипте`).toContain(system);
      expect(outside, `${system} вне охраняемого блока`).not.toContain(system);
    }
  });

  it('правило: вопрос, добавление только после «да», отказ запоминается, удаление снимает правило', () => {
    expect(script).toMatch(/MessageBox MB_YESNO\|MB_ICONQUESTION [^\n]+ IDYES fw_add IDNO fw_declined/u); // без /SD: в тихом режиме вопрос показывается
    expect(script).toContain('advfirewall firewall add rule');
    expect(script).toContain('advfirewall firewall delete rule');
    expect(script).toContain('WriteRegStr HKCU "Software\\viboard" "FirewallRule" "declined"');
    // путь записывается только когда netsh отработал (отмена UAC — «error», не «0»): в следующий раз спросит снова
    expect(script).toMatch(
      /\$\{If\} \$0 == "0"\n\s+WriteRegStr HKCU "Software\\viboard" "FirewallRule" "\$INSTDIR\\\$\{APP_EXE\}"/u,
    );
  });

  it('UD-68: пока программа работает, обновление не пропускается молча — новая версия открывается из временной папки', () => {
    // запущенная программа держит exe: раньше лаунчер молча оставлял старую версию (StrCpy $R6 0), теперь — $R8
    // флаг «работает» выставляется только по замку и сброшен до него
    expect(script).toMatch(/StrCpy \$R8 0[\s\S]*\$\{If\} \$R7 == -1\n\s+StrCpy \$R8 1/u);
    expect(script).toContain('StrCpy $R9 "$TEMP\\viboard-desktop-update"');
    // временная копия открывается с папкой установки и файлом-лаунчером: она предлагает замену и запускает его же
    expect(script).toContain(
      'Exec \'$\\"$R9\\${APP_EXE}$\\" $R8 --replace $\\"$INSTDIR$\\" --launcher $\\"$EXEPATH$\\"\'',
    );
    // и больше лаунчер ничего не делает: реестр и ярлык — только у настоящей установки
    expect(script).toMatch(/--launcher[^\n]+\n\s+!endif\n\s+Goto done/u);
    expect(script).toMatch(/\n\s+done:\n/u);
    // новая версия упакована один раз: у постоянной установки и временной копии — те же данные
    expect(script.match(/File \/r /gu)).toHaveLength(1);
  });

  it('тестовая сборка ничего не запускает: оба Exec — внутри охраняемых блоков', () => {
    expect(outsideTestGuards(script).join('\n')).not.toMatch(/^\s*Exec /gmu);
    expect(script.match(/^\s*Exec /gmu)).toHaveLength(2);
  });

  it('версия лежит в exe как major.minor.patch.0: третья цифра — сборка, не исправление (UD-68)', () => {
    // найдено у владельца: с третьей цифрой в VER_PATCH установленная 0.2.1 казалась новее файла 0.2.2,
    // и лаунчер просто открывал старую программу — без установки и без предложения
    const build = readFileSync(new URL('../../desktop/build.mjs', import.meta.url), 'utf8');
    expect(build).toContain('`/DVER_BUILD=${patch}`');
    expect(build).toContain('`/DVER_PATCH=0`');
  });
});
