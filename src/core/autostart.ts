// Карточка 181: автозапуск при входе в систему. Сама запись — дело оболочки (в exe её делает electron
// через app.setLoginItemSettings); здесь — решение «что делать при старте» и память о выборе владельца
// в config.json. По умолчанию включён — слово владельца.

import { Fail } from './errors.js';
import { readConfig, writeConfig } from './home.js';
import type { AutostartState, Config } from './types.js';

/** Оболочка, которая умеет включать и выключать автозапуск. В npm-версии и на Linux её нет. */
export interface Autostart {
  /** Спросить систему: включён ли автозапуск сейчас. */
  read(): boolean;
  set(on: boolean): void;
}

/** Владелец выключил — выключен; иначе включён. */
export const wantsAutostart = (config: Config): boolean => config.autostart !== false;

/** Старт оболочки: привести систему к желаемому и запомнить выбор — окно настроек показывает его. */
export function syncAutostart(hook: Autostart): void {
  const config = readConfig();
  const on = wantsAutostart(config);
  if (hook.read() !== on) hook.set(on);
  writeConfig({ ...config, autostart: on });
}

export function autostartState(hook: Autostart | undefined): AutostartState {
  return { available: hook !== undefined, on: hook === undefined ? null : hook.read() };
}

/** Переключатель в окне настроек: система и config.json меняются вместе. */
export function setAutostart(hook: Autostart | undefined, on: boolean): AutostartState {
  if (hook === undefined) throw new Fail('available in the desktop app only');
  hook.set(on);
  writeConfig({ ...readConfig(), autostart: on });
  return autostartState(hook);
}
