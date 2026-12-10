// Карточка 046: окно exe в electron-оболочке. Оболочка тонкая — весь код доски тот же, что у CLI:
// главный процесс запускает сервер на 127.0.0.1 и открывает его в окне. Отдельной логики доски здесь нет.

import { BrowserWindow, app, shell } from 'electron';
import { syncAutostart, type Autostart } from '../core/autostart.js';
import { APP } from '../core/names.js';
import { join } from 'node:path';
import { ROOT, UI_DIR } from '../core/paths.js';
import { clearRun, probe, readRun, writeRun } from '../core/run.js';
import { startServer } from '../server/server.js';
import type { ReplaceControl } from '../core/types.js';

/** Значок окна: desktop/icon/icon.png, кладётся в корень пакета при сборке exe (карточка 150). */
const icon = join(ROOT, 'icon.png');

/** Карточка 181: автозапуск при входе в систему — умеют Windows и macOS (electron); Linux — нет. */
const loginItem: Autostart | undefined =
  process.platform === 'win32' || process.platform === 'darwin'
    ? {
        read: () => app.getLoginItemSettings().openAtLogin,
        set: (on) => app.setLoginItemSettings({ openAtLogin: on }),
      }
    : undefined;

/** При старте: автозапуск включён, пока владелец его не выключил, — и это запоминается в config.json. */
export function autostartDefault(): void {
  if (loginItem) syncAutostart(loginItem);
}

/** Открыть доску в окне; окно закрывается — приложение выходит. */
export async function openDesktop(board: string, replace?: ReplaceControl): Promise<void> {
  // Ту же доску уже показывает запущенный `viboard ui` — открываем его, второго сервера не нужно.
  // Временной копии (UD-68) это не подходит: запущенный — та версия, которую она заменяет. Запись «уже запущено»
  // она не пишет и не стирает — та его. Автозапуск тоже не её дело: запись указала бы на файл копии.
  const running = replace === undefined ? readRun(board) : null;
  const server =
    running && (await probe(running))
      ? null
      : await startServer({
          board,
          uiDir: UI_DIR,
          autostart: replace === undefined ? loginItem : undefined,
          replace,
        });
  if (server && replace === undefined)
    writeRun(board, {
      app: APP,
      port: server.port,
      pid: process.pid,
      board,
      startedAt: new Date().toISOString(),
      control: server.control,
    });

  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'viboard',
    // карточка 150: значок viboard — как favicon сайта; в окне, в панели задач и в строке заголовка
    ...(icon === null ? {} : { icon }),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  // Ссылка на GitHub и прочие внешние адреса — в браузер системы, не в новое окно приложения.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(running ? `http://127.0.0.1:${running.port}` : (server?.url ?? ''))) {
      event.preventDefault();
      if (url.startsWith('https://')) void shell.openExternal(url);
    }
  });
  window.on('closed', () => {
    if (server) {
      if (replace === undefined) clearRun(board);
      void server.close();
    }
  });
  // Что видит страница: ошибка загрузки, сообщение консоли, упавший рендер — в stderr запустившего.
  window.webContents.on('did-fail-load', (_event, code, description, url, mainFrame) =>
    console.error(`[viboard] failed to load ${mainFrame ? 'main frame' : 'frame'} ${url}: ${code} ${description}`),
  );
  window.webContents.on('console-message', (event) => {
    if (event.level !== 'info') console.error(`[viboard] page ${event.level}: ${event.message}`);
  });
  window.webContents.on('render-process-gone', (_event, details) =>
    console.error(`[viboard] renderer gone: ${details.reason} (${details.exitCode})`),
  );
  await window.loadURL(server?.url ?? `http://127.0.0.1:${running?.port}`);
}
