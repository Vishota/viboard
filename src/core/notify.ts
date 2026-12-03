// Карточка 186: каждое новое сообщение агента в чатах уходит в Telegram. Отправленное помечается файлом
// в профиле viboard — не в доске: доска остаётся только задачами. Метка создаётся исключительно (wx):
// второй сервер viboard на той же доске сообщение не дублирует.

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { configDir, listCards } from './board.js';
import { listThreads } from './threads.js';
import type { Message, Thread } from './types.js';

/** Лимит Telegram — 4096 знаков; запас — на заголовок. */
export const TELEGRAM_LIMIT = 3500;

/** Как часто смотреть чаты. */
export const NOTIFY_MS = 5000;

/** Профиль: telegram/<каталог чата>/<время записи>-<тег сессии> — метка «отправлено». */
export const notifyDir = (): string => join(configDir(), 'telegram');

/** Время создания чата из имени каталога (2026-11-23T100000Z); не разобралось — null. */
export function createdMs(thread: Thread): number | null {
  const m = /^(\d{4}-\d{2}-\d{2}T)(\d{2})(\d{2})(\d{2})Z$/u.exec(thread.created);
  if (m === null) return null;
  const time = Date.parse(`${m[1] ?? ''}${m[2]}:${m[3]}:${m[4]}Z`);
  return Number.isNaN(time) ? null : time;
}

/** Время записи: у первого сообщения агента оно — в имени каталога. */
const timeOf = (thread: Thread, message: Message): number => message.time ?? createdMs(thread) ?? 0;

/** Метка — по времени и сессии записи, не по номеру: порядок чтения может измениться (mtime answer.md). */
const markPath = (root: string, thread: Thread, message: Message): string =>
  join(root, thread.dir, `${String(timeOf(thread, message))}-${message.session.replace(/[^a-z0-9-]/giu, '_')}`);

/** Одно сообщение — одним текстом: имя карточки, кто написал, текст, вложение. */
export function messageText(board: string, thread: Thread, message: Message): string {
  const title =
    thread.card === '' ? 'General chat' : (listCards(board).find((c) => c.id === thread.card)?.title ?? thread.card);
  return [
    `«${title}» · agent ${message.session}`,
    message.body.trim().slice(0, TELEGRAM_LIMIT),
    message.attachment === null ? '' : `Attachment: ${message.attachment}`,
  ]
    .filter((part) => part !== '')
    .join('\n\n');
}

/** true — отправлено; иначе — текст ошибки для окна настроек. */
export type Sender = (text: string) => Promise<{ ok: true } | { ok: false; error: string }>;

function claim(path: string): boolean {
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, '', { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Один проход: новые сообщения агентов — отправителю. Записи старше `since` (наблюдатель был выключен)
 * и ответы владельца не отправляются. Порядок внутри чата — по записям; между процессами viboard
 * гарантирована только однократность: метку кто-то уже поставил — пропускаем.
 */
export async function notifyOnce(
  board: string,
  send: Sender,
  since: number,
  root: string = notifyDir(),
  threads: Thread[] = listThreads(board),
): Promise<void> {
  for (const thread of threads) {
    for (const message of thread.messages) {
      if (message.side === 'user' || timeOf(thread, message) < since) continue;
      const mark = markPath(root, thread, message);
      if (existsSync(mark)) continue;
      if (!claim(mark)) break; // ставит другой процесс — этот чат подождёт следующего прохода
      const result = await send(messageText(board, thread, message));
      if (!result.ok) {
        rmSync(mark, { force: true }); // не ушло — начнём следующий проход с этой записи
        break;
      }
    }
  }
}

/** Наблюдатель чатов: всё, что написано до старта, — история. */
export function createNotifier(
  board: () => string,
  send: Sender,
  intervalMs: number = NOTIFY_MS,
): { stop: () => void } {
  // время записи — с точностью до секунды: сообщения секунды включения считаем новыми, а не пропущенными
  const since = Math.floor(Date.now() / 1000) * 1000;
  let stopped = false;
  let running = false;
  const tick = async (): Promise<void> => {
    if (running) return;
    running = true;
    try {
      if (!stopped) await notifyOnce(board(), send, since);
    } catch {
      /* неудачный проход — следующий через intervalMs */
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}
