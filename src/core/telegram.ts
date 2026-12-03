// Карточка 186 (UD-65): обмен с Telegram — переключатель, передача токена visendx, наблюдатель чатов.
// Токен владелец вводит в окне настроек только на запись: он уходит в stdin команды visendx и у viboard не хранится.

import { Fail } from './errors.js';
import { readConfig, writeConfig } from './home.js';
import { createNotifier, NOTIFY_MS } from './notify.js';
import type { TelegramState } from './types.js';
import { sendText, setupToken, visendxCommand, type VisendxCommand } from './visendx.js';

export interface TelegramControl {
  state(): TelegramState;
  /** Включить: проверочная строка уходит через visendx — не ушло, настройка не меняется. */
  set(on: boolean): Promise<TelegramState>;
  /** Токен — только в visendx (stdin); chat id — необязательная вторая строка. */
  setupToken(token: string, chatId: string): Promise<TelegramState>;
  /** Остановить наблюдателя — сервер закрывается. */
  stop(): void;
}

const PROBE = 'viboard: chat notifications are on.';

export function createTelegramControl(
  board: () => string,
  command: VisendxCommand = visendxCommand(),
  intervalMs: number = NOTIFY_MS,
): TelegramControl {
  let notifier: { stop: () => void } | null = null;
  let lastError: string | null = null;
  const state = (): TelegramState => ({ on: readConfig().telegram === true, lastError });
  const start = (): void => {
    if (notifier === null)
      notifier = createNotifier(
        board,
        async (text) => {
          const result = await sendText(command, text);
          lastError = result.ok ? null : (result.error ?? 'not sent');
          return result.ok ? { ok: true } : { ok: false, error: result.error ?? 'not sent' };
        },
        intervalMs,
      );
  };
  const stop = (): void => {
    notifier?.stop();
    notifier = null;
  };
  if (readConfig().telegram === true) start();

  const control: TelegramControl = {
    state,
    async set(on) {
      if (on) {
        const probe = await sendText(command, PROBE);
        if (!probe.ok) throw new Fail(probe.error ?? 'visendx did not send the test message');
        lastError = null;
        start();
      } else {
        stop();
      }
      writeConfig({ ...readConfig(), telegram: on });
      return state();
    },
    async setupToken(token, chatId) {
      const result = await setupToken(command, token, chatId);
      if (!result.ok) throw new Fail(result.error ?? 'visendx did not set the token');
      return state();
    },
    stop,
  };
  return control;
}
