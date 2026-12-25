// Треды чата (questions/): папка = разговор владельца с агентами.
// README.md — первое сообщение агента; answer.md — первый ответ владельца (дословно, не редактируется);
// <время>-<тег>-msg.md — сообщения; <время>-<тег>-att-<имя> — вложения (в чате = сообщения-вложения).
// Порядок в треде — время в именах файлов; записи одной сессии не делят секунду, ответ не делит её с записями.
// Общий чат (карточка 231): тред без карточки, начинает его владелец; `to:` во frontmatter сообщения — кому
// (теги сессий; пусто — всем); <время>-<тег>-read — сессия прочитала чат до этого времени.

import { rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { Fail } from './errors.js';
import { ensureDir, listDirs, listFiles, mtimeMs, readText, writeAtomic } from './fs.js';
import { emptyDoc, formatDoc, metaList, metaStr, parseDoc } from './frontmatter.js';
import {
  ARCHIVE_DIR,
  ATT_RE,
  LEGACY_OWNER,
  MSG_RE,
  OWNER,
  READ_RE,
  displayTag,
  sessionTag,
  stamp,
  stampDate,
  utcStamp,
} from './names.js';
import { requireText, safeFilename, saveAsset } from './ops.js';
import type { ArchivedThread, Message, Side, Thread } from './types.js';

/** Чтение снисходительнее записи: старые треды с длинными id сессий (`sess_…`) тоже показываются. */
export const THREAD_READ_RE = /^(\d{4}-\d{2}-\d{2}T\d{6}Z)-(.+?)-(\d{3,}-[a-z0-9-]+|-)-q$/u;

const sideOf = (tag: string): Side => (tag === OWNER || tag === LEGACY_OWNER ? 'user' : 'agent');
const ownerTag = (tag: string): string => (tag === LEGACY_OWNER ? OWNER : tag);

/** Секунда answer.md (его mtime): записи треда её не занимают — порядок остаётся однозначным. */
function answeredSecond(path: string): number | null {
  const ms = mtimeMs(join(path, 'answer.md'));
  return ms === null ? null : Math.floor(ms / 1000) * 1000;
}

const avoidAnswer =
  (path: string): ((utc: string) => boolean) =>
  (utc) => {
    const ms = answeredSecond(path);
    return ms !== null && utcStamp(new Date(ms)) === utc;
  };

export function threadPath(board: string, dir: string): string {
  if (!THREAD_READ_RE.test(dir)) throw new Fail('invalid thread name');
  return join(board, 'questions', dir);
}

export function listThreads(board: string): Thread[] {
  return readThreads(join(board, 'questions'));
}

/** Треды в архиве (карточка 168) — читаются так же: агент видит их в `viboard show`. */
export function listArchivedThreads(board: string, cardId?: string): Thread[] {
  return readThreads(join(board, ARCHIVE_DIR, 'questions'), cardId);
}

function readThreads(root: string, cardId?: string): Thread[] {
  const out: Thread[] = [];
  for (const dir of listDirs(root)) {
    const m = THREAD_READ_RE.exec(dir);
    if (!m?.[1] || !m[2] || m[3] === undefined) continue;
    // с id карточки читаются только её треды — остальные папки архива не открываются
    if (cardId !== undefined && (m[3] === '-' ? '' : m[3]) !== cardId) continue;
    const path = join(root, dir);
    const readme = readText(join(path, 'README.md'));
    if (readme === null) continue;
    const first = parseDoc(readme);
    // общий чат начинает владелец (карточка 231): README — его первое сообщение
    const byOwner = metaStr(first, 'from', m[2]) === OWNER;
    const messages: Message[] = [
      {
        side: byOwner ? 'user' : 'agent',
        session: byOwner ? OWNER : displayTag(metaStr(first, 'from', m[2])),
        time: stampDate(m[1]).getTime(),
        body: first.body,
        attachment: null,
        to: metaList(first, 'to'),
      },
    ];
    const answer = readText(join(path, 'answer.md'));
    if (answer !== null) {
      messages.push({
        side: 'user',
        session: OWNER,
        time: answeredSecond(path),
        body: answer.trim(),
        attachment: null,
        to: [],
      });
    }
    for (const file of listFiles(path)) {
      if (file === 'README.md' || file === 'answer.md') continue;
      const msg = MSG_RE.exec(file);
      if (msg?.[1] && msg[2]) {
        const doc = parseDoc(readText(join(path, file)) ?? '');
        messages.push({
          side: metaStr(doc, 'from') === 'user' ? 'user' : 'agent',
          session: displayTag(metaStr(doc, 'session', msg[2])),
          time: stampDate(msg[1]).getTime(),
          body: doc.body,
          attachment: null,
          to: metaList(doc, 'to'),
        });
        continue;
      }
      const att = ATT_RE.exec(file);
      if (att?.[1] && att[2] && att[3]) {
        messages.push({
          side: sideOf(att[2]),
          session: ownerTag(att[2]),
          time: stampDate(att[1]).getTime(),
          body: att[3],
          attachment: file,
          to: [],
        });
      }
    }
    messages.sort((a, b) => (a.time ?? 0) - (b.time ?? 0)); // сортировка устойчива: равные времена — по имени
    const last = messages.at(-1);
    out.push({
      dir,
      card: m[3] === '-' ? '' : m[3],
      created: m[1],
      answered: messages.some((x) => x.side === 'user'),
      lastFrom: last?.side ?? 'agent',
      messages,
    });
  }
  return out.sort((a, b) => b.created.localeCompare(a.created));
}

/** Сводки тредов папки (карточка 168: окно архива читает их при каждом опросе) — только первое сообщение.
 *  Порядок — по дате создания, новые сверху. */
export function threadSummariesOf(root: string): ArchivedThread[] {
  const out: ArchivedThread[] = [];
  for (const dir of listDirs(root)) {
    const m = THREAD_READ_RE.exec(dir);
    if (!m?.[1] || m[3] === undefined) continue;
    const readme = readText(join(root, dir, 'README.md'));
    if (readme === null) continue;
    out.push({
      dir,
      card: m[3] === '-' ? '' : m[3],
      created: m[1],
      title:
        parseDoc(readme)
          .body.split('\n')
          .find((line) => line.trim() !== '')
          ?.trim() ?? '',
    });
  }
  return out.sort((a, b) => b.created.localeCompare(a.created));
}

/** Тред без карточки — общий чат (карточка 231): место карточки в имени занимает `-`. */
export const isGeneralDir = (dir: string): boolean => THREAD_READ_RE.exec(dir)?.[3] === '-';

/** Общий чат доски — тред без карточки; нет его (или он в архиве) — null. */
export const generalChat = (board: string): Thread | null => listThreads(board).find((t) => t.card === '') ?? null;

export const MAX_TO = 12;

/** Адресаты сообщения общего чата: теги сессий без повторов; пусто — всем. */
export function addressTags(input: unknown): string[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) throw new Fail('"to" must be a list of session tags');
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') throw new Fail('"to" must be a list of session tags');
    let tag: string;
    try {
      tag = sessionTag(item);
    } catch (e) {
      throw new Fail(`"to": ${(e as Error).message}`);
    }
    if (!out.includes(tag)) out.push(tag);
  }
  if (out.length > MAX_TO) throw new Fail(`"to": at most ${MAX_TO} session tags`);
  return out;
}

/** Общий чат начинает владелец (карточка 231): первое сообщение — README треда без карточки. Один на доску. */
export function startGeneralChat(
  board: string,
  text: string,
  to: unknown = undefined,
  options: { now?: Date } = {},
): string {
  const body = requireText(text, 'message');
  const tags = addressTags(to);
  if (generalChat(board) !== null) throw new Fail('the general chat already exists');
  const qdir = join(board, 'questions');
  ensureDir(qdir);
  const token = stamp({ dir: qdir, session: OWNER, asOwner: true, kind: 'q', now: options.now });
  ensureDir(join(qdir, token));
  writeAtomic(
    join(qdir, token, 'README.md'),
    formatDoc(emptyDoc(), { from: OWNER, created: token.slice(0, 18), ...(tags.length > 0 ? { to: tags } : {}) }, body),
  );
  return token;
}

export interface InboxItem {
  message: Message;
  /** Тебе, всем или другим сессиям — тогда это общая переписка и, возможно, не себе. */
  forYou: 'you' | 'all' | 'other';
}

export interface Inbox {
  thread: Thread | null;
  items: InboxItem[];
  /** Сессия ещё не читала этот чат. */
  fresh: boolean;
  /** Непрочитанные сообщения другим сессиям, не печатаемые при первом чтении. */
  skipped: number;
}

/** Отметка прочитанного сессии в треде: время последней; -1 — отметки нет. */
function readMarker(dir: string, tag: string): number {
  let latest = -1;
  for (const file of listFiles(dir)) {
    const m = READ_RE.exec(file);
    if (m?.[1] && m[2] === tag) latest = Math.max(latest, stampDate(m[1]).getTime());
  }
  return latest;
}

/**
 * Непрочитанное сессии в общем чате (карточка 231): сообщения владельца позже её отметки прочитанного.
 * Сессия ещё не читала чат: печатаются адресованные ей и всем; адресованные другим посчитаны, но не печатаются.
 */
export function unreadGeneral(board: string, session: string): Inbox {
  const tag = sessionTag(session);
  const thread = generalChat(board);
  if (thread === null) return { thread: null, items: [], fresh: false, skipped: 0 };
  const marker = readMarker(join(board, 'questions', thread.dir), tag);
  const fresh = marker < 0;
  const items: InboxItem[] = [];
  let skipped = 0;
  for (const message of thread.messages) {
    if (message.side !== 'user' || (message.time ?? 0) <= marker) continue;
    const forYou: InboxItem['forYou'] = message.to.length === 0 ? 'all' : message.to.includes(tag) ? 'you' : 'other';
    if (fresh && forYou === 'other') skipped++;
    else items.push({ message, forYou });
  }
  return { thread, items, fresh, skipped };
}

/** Прочитано до сих пор: новая отметка <время>-<тег>-read, прежние отметки этой сессии снимаются. */
export function markGeneralRead(board: string, session: string, options: { now?: Date } = {}): void {
  const tag = sessionTag(session);
  const thread = generalChat(board);
  if (thread === null) return;
  const dir = join(board, 'questions', thread.dir);
  const token = stamp({ dir, session: tag, kind: 'read', now: options.now });
  writeAtomic(join(dir, token), '');
  for (const file of listFiles(dir)) {
    if (file !== token && READ_RE.exec(file)?.[2] === tag) rmSync(join(dir, file), { force: true });
  }
}

/**
 * Сообщение владельца: первое — в answer.md (дословно), дальнейшие — файлом <время>-owner-msg.md.
 * Карточка 231: адресаты (`to`) — только в общем чате; в чате, который начал владелец, и первое сообщение — msg.
 */
export function postOwnerMessage(
  board: string,
  dir: string,
  text: string,
  to: unknown = undefined,
  options: { now?: Date } = {},
): string {
  const body = requireText(text, 'message');
  const path = threadPath(board, dir);
  const readme = readText(join(path, 'README.md'));
  if (readme === null) throw new Fail('thread not found');
  const tags = addressTags(to);
  if (tags.length > 0 && !isGeneralDir(dir)) throw new Fail('addresses («to») are only for the general chat');
  const answer = join(path, 'answer.md');
  if (readText(answer) === null && metaStr(parseDoc(readme), 'from') !== OWNER) {
    // ответ занимает свободную секунду, как запись; его mtime — ровно эта секунда
    const reserved = stamp({ dir: path, session: OWNER, kind: 'msg', asOwner: true });
    const at = stampDate(reserved.slice(0, 18));
    writeAtomic(answer, `${body}\n`);
    try {
      utimesSync(answer, at, at);
    } catch {
      /* файловая система не даёт задать mtime — остаётся фактическое время записи, порядок в треде сохраняется */
    }
    return 'answer.md';
  }
  const token = stamp({
    dir: path,
    session: OWNER,
    kind: 'msg',
    asOwner: true,
    now: options.now,
    occupied: avoidAnswer(path),
  });
  writeAtomic(
    join(path, `${token}.md`),
    formatDoc(emptyDoc(), { from: 'user', session: OWNER, ...(tags.length > 0 ? { to: tags } : {}) }, body),
  );
  return `${token}.md`;
}

/** Вложение владельца в тред — отдельный файл <время>-owner-att-<имя>. Возвращает имя файла. */
export function postOwnerAttachment(board: string, dir: string, filename: string, data: Buffer): string {
  const path = threadPath(board, dir);
  if (readText(join(path, 'README.md')) === null) throw new Fail('thread not found');
  const token = stamp({
    dir: path,
    session: OWNER,
    kind: 'att',
    asOwner: true,
    occupied: avoidAnswer(path),
  });
  return saveAsset(path, `${token}-${safeFilename(filename)}`, data);
}
