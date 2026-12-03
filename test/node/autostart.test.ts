import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  autostartState,
  setAutostart,
  syncAutostart,
  wantsAutostart,
  type Autostart,
} from '../../src/core/autostart.js';
import { Fail } from '../../src/core/errors.js';
import { readConfig, writeConfig } from '../../src/core/home.js';

// Карточка 181: автозапуск при входе — по умолчанию включён, выбор владельца помнится в config.json.
describe('автозапуск при входе (карточка 181)', () => {
  const home = mkdtempSync(join(tmpdir(), 'viboard-autostart-'));
  const previous = process.env.VIBOARD_HOME;
  beforeEach(() => {
    process.env.VIBOARD_HOME = home;
    writeConfig({});
  });
  afterAll(() => {
    if (previous === undefined) delete process.env.VIBOARD_HOME;
    else process.env.VIBOARD_HOME = previous;
    rmSync(home, { recursive: true, force: true });
  });

  /** Заглушка системы: помнит состояние и число обращений. */
  function fakeSystem(initial: boolean): Autostart & { sets: boolean[]; reads: number } {
    const hook = {
      on: initial,
      sets: [] as boolean[],
      reads: 0,
      read(): boolean {
        hook.reads++;
        return hook.on;
      },
      set(value: boolean): void {
        hook.sets.push(value);
        hook.on = value;
      },
    };
    return hook;
  }

  it('настройки нет — автозапуск нужен; владелец выключил — не нужен', () => {
    expect(wantsAutostart({})).toBe(true);
    expect(wantsAutostart({ autostart: true })).toBe(true);
    expect(wantsAutostart({ autostart: false })).toBe(false);
  });

  it('старт оболочки: без настройки включает и запоминает; системе менять нечего — не трогает', () => {
    const off = fakeSystem(false);
    syncAutostart(off);
    expect(off.sets).toEqual([true]);
    expect(readConfig()).toEqual({ autostart: true });

    const already = fakeSystem(true);
    syncAutostart(already);
    expect(already.sets).toEqual([]);
    expect(readConfig()).toEqual({ autostart: true });

    // владелец выключил, а запись в системе вернулась (переустановка) — снова выключена
    writeConfig({ autostart: false });
    const stray = fakeSystem(true);
    syncAutostart(stray);
    expect(stray.sets).toEqual([false]);
  });

  it('окно настроек: без оболочки недоступно и не переключается; с оболочкой — система и config.json вместе', () => {
    expect(autostartState(undefined)).toEqual({ available: false, on: null });
    expect(() => setAutostart(undefined, true)).toThrow(Fail);

    const system = fakeSystem(false);
    expect(autostartState(system)).toEqual({ available: true, on: false });
    expect(setAutostart(system, true)).toEqual({ available: true, on: true });
    expect(system.sets).toEqual([true]);
    expect(readConfig()).toEqual({ autostart: true });
    setAutostart(system, false);
    expect(readConfig()).toEqual({ autostart: false });
  });

  it('другая настройка в config.json не теряется', () => {
    writeConfig({ board: 'C:/boards/demo' });
    syncAutostart(fakeSystem(false));
    expect(readConfig()).toEqual({ board: 'C:/boards/demo', autostart: true });
  });
});
