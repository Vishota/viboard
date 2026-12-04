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
});
