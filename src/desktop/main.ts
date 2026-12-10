// Карточка 046: exe в electron-оболочке. Оболочка тонкая — весь код доски тот же, что у CLI:
// главный процесс запускает сервер на 127.0.0.1 и открывает его в окне. Отдельной логики доски здесь нет.

import { BrowserWindow, Menu, app, dialog } from 'electron';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ownPackage } from '../core/paths.js';
import { autostartDefault, openDesktop } from './app.js';
import { prepareDesktopBoard } from './board.js';
import { createReplace, removePayload, replaceArgs, systemDeps } from './replace.js';

function fatal(error: unknown): void {
  dialog.showErrorBox('viboard', `${error instanceof Error ? error.message : String(error)}`);
}

// UD-68: лаунчер открыл временную копию, потому что установленная версия работает; её и предлагаем заменить
const start = replaceArgs(process.argv, process.execPath, tmpdir());
const temp = start !== null && 'args' in start ? start.args : undefined;
// своя папка данных: у установленной версии она занята (одна программа — один экземпляр), копия — второй
if (temp !== undefined) app.setPath('userData', join(temp.payload, 'user-data'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  app.on('window-all-closed', () => void app.quit());
  void app.whenReady().then(async () => {
    if (start !== null && !('args' in start)) {
      // с `--replace`, но не из временной папки: обычной программой не прикидываемся — выходим честно
      fatal(new Error(start.invalid));
      void app.quit();
      return;
    }
    // копия живёт до замены или закрытия окна — в обоих случаях убрать за собой папку
    if (temp !== undefined) app.on('quit', () => removePayload(temp.payload));
    // Идентификатор окна для панели задач — тот же, что у ярлыков установщика (build.appId): тогда закреплённый
    // значок и работающее окно — одно приложение. Без appId (запуск из репозитория) — путь к exe.
    const appId = ownPackage()?.json.appId;
    app.setAppUserModelId(typeof appId === 'string' ? appId : process.execPath);
    Menu.setApplicationMenu(null); // без строки меню File / Edit / View / Window
    // карточка 181: автозапуск при входе — по умолчанию включён; отказ системы не мешает открыть доску.
    // Не у временной копии (UD-68): запись автозапуска указала бы на её файл, а не на установленный.
    if (temp === undefined) {
      try {
        autostartDefault();
      } catch (error) {
        console.error(`[viboard] autostart: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    try {
      const replace =
        temp === undefined
          ? undefined
          : createReplace(temp, {
              ...systemDeps(),
              // ответ об успехе уже ушёл окну; через мгновение его закроет выход приложения
              done: () => setTimeout(() => void app.quit(), 700),
            });
      await openDesktop(await prepareDesktopBoard(), replace);
    } catch (error) {
      fatal(error);
      void app.quit();
    }
  });
}
