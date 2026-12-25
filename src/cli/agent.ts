// Команды агента-исполнителя и проверяющего: один шаг протокола — одна команда.
// Каждая команда оставляет доску целостной: лок, запись, колонка — вместе или ничего.

import { join } from 'node:path';
import { archiveDir, findArchivedCard, listArchivedCards, listArchive } from '../core/archive.js';
import { findCards, isAnswered, listCards, oneCard, readCard, readColumns, readEntries } from '../core/board.js';
import { Fail } from '../core/errors.js';
import { readText } from '../core/fs.js';
import { ARCHIVE_DIR, ARCHIVED_FROM, newSessionTag } from '../core/names.js';
import { ask, claim, note, verdictFail, verdictPass, readyForReview } from '../core/ops.js';
import { toPosix } from '../core/paths.js';
import { generalChat, listArchivedThreads, listThreads, markGeneralRead, unreadGeneral } from '../core/threads.js';
import type { Card, Message } from '../core/types.js';
import { flag, option, type Args } from './args.js';
import { need, requireBoard, requireSession, sessionOf, textArg } from './context.js';
import { say } from './io.js';

/** `viboard session` — новый тег сессии (или $VIBOARD_SESSION, если среда его задаёт). */
export function cmdSession(): number {
  say(newSessionTag());
  return 0;
}

/** `viboard ls [колонка | archive]` — вся доска по одной строке на карточку; `archive` — содержимое архива.
 *  Карточка 231: над доской — строка о непрочитанном в общем чате (когда сессия известна). */
export function cmdLs(args: Args): number {
  const board = requireBoard(args);
  const only = args.positional[1];
  const columns = readColumns(board);
  const wanted = option(args, 'label'); // карточка 059: viboard ls --label v0.2.0
  const unread = unreadLine(board, sessionOf(args));
  // карточка 168: архив — не колонка, но `viboard ls archive` его показывает
  if (only === ARCHIVE_DIR) {
    if (unread !== '') say(unread);
    return sayArchive(board, wanted);
  }
  if (only !== undefined && !columns.includes(only)) {
    throw new Fail(`no column «${only}»; columns: ${columns.join(', ')}`);
  }
  const cards = listCards(board).filter((c) => wanted === undefined || c.labels.includes(wanted));
  // вопрос агенту без ответа владельца — пометка: здесь нужно слово владельца
  const open = new Set(
    listThreads(board)
      .filter((t) => t.lastFrom === 'agent' && t.card !== '')
      .map((t) => t.card),
  );
  if (unread !== '') say(unread);
  const idWidth = Math.max(4, ...cards.map((c) => c.id.length)) + 2;
  const projectWidth = Math.min(26, Math.max(4, ...cards.map((c) => c.project.length))) + 2;
  for (const column of columns) {
    if (only !== undefined && column !== only) continue;
    const here = cards.filter((c) => c.column === column);
    say(`${column} (${here.length})`);
    for (const c of here) {
      const lock = c.lockedBy ? `lock-${c.lockedBy}  ` : ''; // answered — ответ владельца получен (карточка 057)
      const answered = isAnswered(c) ? 'answered  ' : '';
      const question = open.has(c.id) ? 'question  ' : '';
      const labels = c.labels.length > 0 ? `[${c.labels.join(', ')}]  ` : '';
      say(
        `  P${c.priority}  ${c.id.padEnd(idWidth)}${c.project.padEnd(projectWidth)}${lock}${question}${answered}${labels}${c.title}`,
      );
    }
  }
  return 0;
}

/** `viboard ls archive` (карточка 168): карточки — новые сверху, с колонкой, откуда ушли; затем треды архива. */
function sayArchive(board: string, label: string | undefined): number {
  const archive = listArchive(board);
  const cards = archive.cards.filter((c) => label === undefined || c.labels.includes(label));
  const idWidth = Math.max(4, ...cards.map((c) => c.id.length)) + 2;
  const projectWidth = Math.min(26, Math.max(4, ...cards.map((c) => c.project.length))) + 2;
  const fromWidth = Math.max(5, ...cards.map((c) => c.from.length)) + 3;
  say(`archive (${cards.length} cards, ${archive.threads.length} threads) — restore: viboard unarchive <id>`);
  for (const c of cards) {
    const labels = c.labels.length > 0 ? `[${c.labels.join(', ')}]  ` : '';
    say(
      `  P${c.priority}  ${c.id.padEnd(idWidth)}${c.project.padEnd(projectWidth)}from ${(c.from + '/').padEnd(fromWidth)}${labels}${c.title}`,
    );
  }
  for (const t of archive.threads) {
    say(`  thread ${t.dir}  ·  ${t.card === '' ? 'general' : t.card}  ${t.title}`);
  }
  return 0;
}

/** Текст с отступом — как записан, полностью. */
const indent = (text: string): string =>
  text
    .trim()
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');

/** Карточка на доске, нет её — в архиве (карточка 168): show и find читают архив так же. */
function cardAnywhere(board: string, ref: string): Card {
  if (findCards(board, ref).length === 0) {
    const archived = findArchivedCard(board, ref);
    if (archived) return readCard(board, ARCHIVE_DIR, archived.name);
  }
  return oneCard(board, ref);
}

/** `viboard show <id> [--log]` — карточка: путь, README целиком, вопрос владельцу с его ответом, имена записей (с --log — их текст). */
export function cmdShow(args: Args): number {
  const board = requireBoard(args);
  const card = cardAnywhere(board, need(args.positional[1], 'card id'));
  // карточка 168: карточка в архиве читается так же — агенту видно, что она не на доске
  const from = card.meta[ARCHIVED_FROM];
  const archived = card.column === ARCHIVE_DIR;
  say(`${card.name} · ${archived ? `archive/ (from ${typeof from === 'string' ? from : '?'}/)` : `${card.column}/`}`);
  say(toPosix(card.dir));
  if (archived) say(`in the archive — restore: viboard unarchive ${card.id}`);
  say('');
  say(readText(join(card.dir, 'README.md')) ?? '');
  if (card.lockedBy) say(`\nheld by lock-${card.lockedBy}`);
  if (card.assets.length > 0) say(`\nassets: ${card.assets.join(', ')}`);
  // карточка 140: вопрос владельцу и его ответ печатаются целиком — без --log
  say(questionsText(board, card.id));
  const entries = readEntries(card);
  say(`\nlog (${entries.length}):`);
  for (const e of entries) {
    say(`  ${e.file}`);
    if (flag(args, 'log')) say(e.text.replace(/\n/gu, '\n    '));
  }
  return 0;
}

/** Карточка 140: ветки карточки печатаются целиком, каждым сообщением по порядку — агент читает всю переписку,
 *  не только первый вопрос и последний ответ. Без ответа владельца — прямая фраза об этом. */
export function questionsText(board: string, cardId: string): string {
  // карточка 168: треды архива печатаются так же — карточка в архиве не теряет свою переписку
  const archivedThreads = listArchivedThreads(board, cardId);
  const archived = new Set(archivedThreads.map((t) => t.dir));
  const threads = [...listThreads(board).filter((t) => t.card === cardId), ...archivedThreads];
  const out: string[] = [];
  threads.forEach((thread, i) => {
    const answered = thread.messages.some((m) => m.side === 'user');
    out.push(
      `\nthread ${threads.length > 1 ? `${i + 1}/${threads.length} ` : ''}(${archived.has(thread.dir) ? 'archived, ' : ''}${answered ? 'answered by the owner' : 'no answer yet'}) — read every message, the last ones included:`,
    );
    if (thread.messages.length === 0) out.push('  (empty)');
    for (const message of thread.messages) {
      out.push(`  ${message.side === 'user' ? 'owner' : `agent ${message.session}`}:\n${indent(message.body)}`);
    }
    if (!answered) out.push('  the owner has not answered yet — do not decide for them');
  });
  return out.join('\n');
}

/** `viboard find <id|фрагмент>` — путь к карточке (путь не кэшируется: колонка могла смениться). */
export function cmdFind(args: Args): number {
  const board = requireBoard(args);
  const ref = need(args.positional[1], 'card id or name fragment');
  const matches = (c: { id: string; name: string }): boolean =>
    c.id === ref || c.name.includes(ref) || c.id.includes(ref);
  const hits = listCards(board).filter(matches);
  // карточка 168: архив ищется так же — путь к карточке в архиве с пометкой
  const archived = listArchivedCards(board).filter(matches);
  if (hits.length === 0 && archived.length === 0) {
    throw new Fail(`nothing matches «${ref}» — viboard ls lists the board`);
  }
  for (const c of hits) say(toPosix(c.dir));
  for (const c of archived) say(`${toPosix(join(archiveDir(board), c.name))}  (archive)`);
  return 0;
}

const moved = (card: Card): void => say(`${card.name} → ${card.column}/`);

/** `viboard claim <id>` — lock → запись → doing/. */
export function cmdClaim(args: Args): number {
  const tag = requireSession(args);
  const card = claim(requireBoard(args), need(args.positional[1], 'card id'), tag, { force: flag(args, 'force') });
  moved(card);
  say(`lock-${tag}`);
  return 0;
}

/** `viboard note <id> <текст | --file F>` — запись в log/ карточки. */
export function cmdNote(args: Args): number {
  const board = requireBoard(args);
  const ref = need(args.positional[1], 'card id');
  say(`log/${note(board, ref, requireSession(args), textArg(args, 2, 'note text'))}`);
  return 0;
}

/** Карточка 231: строка о непрочитанном в общем чате; нет непрочитанного или сессия не задана — пусто. */
function unreadLine(board: string, session: string | undefined): string {
  if (session === undefined) return '';
  const { items, skipped } = unreadGeneral(board, session);
  const count = items.length + skipped;
  return count === 0 ? '' : `general chat: ${count} unread message(s) from the owner — viboard inbox`;
}

/** Время сообщения одной строкой: `2026-12-25 14:02:10 UTC` — как в именах файлов доски. */
function when(ms: number | null): string {
  if (ms === null) return '';
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC`;
}

/** Кому сообщение общего чата: тебе, всем или другим сессиям — тогда это может быть и не тебе. */
function addressed(message: Message, tag: string): string {
  if (message.to.length === 0) return 'to everyone';
  if (message.to.includes(tag)) return `to you (${tag})`;
  return `to ${message.to.join(', ')} — not you: general conversation, it may not be for you`;
}

function sayChatMessage(message: Message, tag: string): void {
  const who = message.side === 'user' ? `owner · ${addressed(message, tag)}` : `agent ${message.session}`;
  say('');
  say(`${when(message.time)} · ${who}`);
  say(indent(message.attachment === null ? message.body : `attachment ${message.attachment}`));
}

/**
 * `viboard inbox [--all]` — непрочитанное от владельца в общем чате (карточка 231): печатается и помечается
 * прочитанным (`<время>-<тег>-read` в папке чата). `--all` — весь чат как есть, ничего не помечается.
 */
export function cmdInbox(args: Args): number {
  const board = requireBoard(args);
  const tag = requireSession(args);
  const chat = generalChat(board);
  if (chat === null) {
    say('general chat: the owner has not started it — there are no messages');
    return 0;
  }
  if (flag(args, 'all')) {
    say(`general chat — the whole chat, ${chat.messages.length} message(s):`);
    for (const message of chat.messages) sayChatMessage(message, tag);
    return 0;
  }
  const { items, skipped } = unreadGeneral(board, tag);
  const count = items.length + skipped;
  if (count === 0) {
    say('general chat: no unread messages from the owner');
    return 0;
  }
  say(`general chat — ${count} unread message(s) from the owner:`);
  for (const item of items) sayChatMessage(item.message, tag);
  if (skipped > 0) {
    say('');
    say(
      `${skipped} message(s) addressed to other sessions are not printed on the first read; new ones come with a note. The whole chat: viboard inbox --all`,
    );
  }
  markGeneralRead(board, tag);
  return 0;
}

/** `viboard ask <id> <вопрос | --file F>` — тред в questions/, запись, blocked/. */
export function cmdAsk(args: Args): number {
  const board = requireBoard(args);
  const ref = need(args.positional[1], 'card id');
  const { card, thread } = ask(board, ref, requireSession(args), textArg(args, 2, 'question'));
  say(`questions/${thread}/`);
  moved(card);
  return 0;
}

/** `viboard review <id> <what was done and how it was verified | --file F>` — готово к проверке. */
export function cmdReview(args: Args): number {
  const board = requireBoard(args);
  const ref = need(args.positional[1], 'card id');
  moved(readyForReview(board, ref, requireSession(args), textArg(args, 2, 'what was done and how it was verified')));
  return 0;
}

/** `viboard pass <id> [чем подтверждено]` — вердикт проверяющего: done/. */
export function cmdPass(args: Args): number {
  const board = requireBoard(args);
  const ref = need(args.positional[1], 'card id');
  const text = args.positional.slice(2).join(' ');
  moved(verdictPass(board, ref, requireSession(args), text));
  return 0;
}

/** `viboard fail <id> <находка | --file F>` — вердикт проверяющего: возврат в doing/. */
export function cmdFail(args: Args): number {
  const board = requireBoard(args);
  const ref = need(args.positional[1], 'card id');
  moved(verdictFail(board, ref, requireSession(args), textArg(args, 2, 'finding')));
  return 0;
}
