// Архив (карточка 168): карточки и треды вне колонок — мусор не мешает работать, нужное возвращается.
// archive/<карточка>/ и archive/questions/<тред>/. Архив — не колонка (board.ts: NOT_COLUMNS): ls, check и
// счётчики его не видят, git синхронизирует его вместе с доской. Карточка уходит в архив вместе со своими
// тредами и возвращается в ту колонку, откуда ушла (слово владельца, 1.12: вариант A).

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { oneCard, readCard, readCardDoc, readColumns } from './board.js';
import { Fail } from './errors.js';
import { ensureDir, isRealDir, isRealFile, listDirs, movePath, writeAtomic } from './fs.js';
import { formatDoc } from './frontmatter.js';
import { ARCHIVE_DIR, ARCHIVED_AT, ARCHIVED_FROM, OWNER, sessionTag } from './names.js';
import { addBoardLog } from './ops.js';
import { THREAD_READ_RE, listThreads, threadSummariesOf } from './threads.js';
import type { ArchivedCard, ArchiveState, Card } from './types.js';

export interface ArchiveOptions {
  /** Тег того, кто архивирует; по умолчанию — владелец. */
  session?: string;
  now?: Date;
}

export const archiveDir = (board: string): string => join(board, ARCHIVE_DIR);
export const archiveQuestionsDir = (board: string): string => join(archiveDir(board), 'questions');

const archivedOf = (board: string, name: string): ArchivedCard => {
  const card = readCard(board, ARCHIVE_DIR, name);
  const from = card.meta[ARCHIVED_FROM];
  const at = card.meta[ARCHIVED_AT];
  return {
    id: card.id,
    name: card.name,
    project: card.project,
    priority: card.priority,
    title: card.title,
    labels: card.labels,
    from: typeof from === 'string' ? from : '',
    archivedAt: typeof at === 'string' ? at : '',
  };
};

/** Карточки в архиве — папки рядом с questions/, в которых есть README.md. */
export function listArchivedCards(board: string): ArchivedCard[] {
  const root = archiveDir(board);
  if (!isRealDir(root)) return [];
  return listDirs(root)
    .filter((name) => name !== 'questions' && isRealFile(join(root, name, 'README.md')))
    .map((name) => archivedOf(board, name));
}

/** Содержимое архива: карточки — по времени архивации, треды — по дате создания (новые сверху). */
export function listArchive(board: string): ArchiveState {
  const cards = listArchivedCards(board).sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
  return { cards, threads: threadSummariesOf(archiveQuestionsDir(board)) };
}

/** Карточки в архиве по id или имени папки — как findCards на доске: точное имя → точный id → фрагмент. */
export function findArchivedCards(board: string, ref: string): ArchivedCard[] {
  const r = ref.trim();
  if (!r || /[/\\]/u.test(r)) throw new Fail('expected a card id or a name fragment — without a path');
  const all = listArchivedCards(board);
  const byName = all.filter((c) => c.name === r);
  if (byName.length > 0) return byName;
  const byId = all.filter((c) => c.id === r);
  if (byId.length > 0) return byId;
  return all.filter((c) => c.name.includes(r) || c.id.includes(r));
}

/** Одна карточка в архиве; нет её — подсказка, несколько — список: нужен полный id. */
export function findArchivedCard(board: string, ref: string): ArchivedCard {
  const hits = findArchivedCards(board, ref);
  const first = hits[0];
  if (hits.length === 1 && first) return first;
  if (hits.length === 0) throw new Fail(`card not found in the archive: «${ref}» — viboard ls archive lists it`);
  throw new Fail(
    `«${ref}» matches several cards in the archive — use the full folder name:\n  ${hits.map((c) => c.name).join('\n  ')}`,
  );
}

const who = (tag: string): string => (tag === OWNER ? 'by the owner' : `by session ${tag}`);

/** Карточка — в архив вместе с её тредами. Занятую карточку архивировать нельзя; тред, который ждёт ответа
 *  владельца, — тоже: вопрос исчез бы из чата без ответа. Все проверки — до первого переноса. */
export function archiveCard(board: string, ref: string, options: ArchiveOptions = {}): ArchivedCard {
  const card = oneCard(board, ref);
  if (card.lockedBy) {
    throw new Fail(`${card.name}: in progress (lock-${card.lockedBy}) — only a free card can be archived`);
  }
  const threads = listThreads(board).filter((t) => t.card === card.id);
  const waiting = threads.find((t) => !t.answered);
  if (waiting) {
    throw new Fail(`«${waiting.dir}» is waiting for the owner — answer or ignore it before archiving the card`);
  }
  const tag = sessionTag(options.session ?? OWNER, { owner: true });
  const now = options.now ?? new Date();
  const target = join(archiveDir(board), card.name);
  if (existsSync(target)) throw new Fail(`${card.name}: a folder with this name is already in the archive`);
  const occupied = threads.find((t) => existsSync(join(archiveQuestionsDir(board), t.dir)));
  if (occupied) throw new Fail(`«${occupied.dir}» is already in the archive`);
  const doc = readCardDoc(card);
  writeAtomic(
    join(card.dir, 'README.md'),
    formatDoc(doc, { [ARCHIVED_FROM]: card.column, [ARCHIVED_AT]: now.toISOString() }, doc.body),
  );
  ensureDir(archiveDir(board));
  movePath(card.dir, target);
  for (const thread of threads) archiveThread(board, thread.dir);
  addBoardLog(board, {
    type: 'note',
    session: tag,
    card: card.id,
    text: `Archived from ${card.column}/ to ${ARCHIVE_DIR}/ ${who(tag)}.`,
    now,
    asOwner: tag === OWNER,
  });
  return archivedOf(board, card.name);
}

/** Карточка из архива — в ту колонку, откуда ушла; нет такой колонки — в todo/. Треды возвращаются с ней. */
export function unarchiveCard(board: string, ref: string, options: ArchiveOptions = {}): Card {
  const archived = findArchivedCard(board, ref);
  const tag = sessionTag(options.session ?? OWNER, { owner: true });
  const now = options.now ?? new Date();
  const columns = readColumns(board);
  const to = [archived.from, 'todo', columns[0]].find(
    (column) => column !== undefined && column !== '' && columns.includes(column),
  );
  if (to === undefined) throw new Fail('no column to restore the card to');
  const card = readCard(board, ARCHIVE_DIR, archived.name);
  if (existsSync(join(board, to, card.name))) {
    throw new Fail(`${card.name}: a folder with this name already exists in ${to}/`);
  }
  const dirs = archivedThreadDirs(board, card.id);
  const clash = dirs.find((dir) => existsSync(join(board, 'questions', dir)));
  if (clash) throw new Fail(`«${clash}» is already on the board`);
  const doc = readCardDoc(card);
  writeAtomic(
    join(card.dir, 'README.md'),
    formatDoc(doc, { [ARCHIVED_FROM]: undefined, [ARCHIVED_AT]: undefined }, doc.body),
  );
  movePath(card.dir, join(board, to, card.name));
  for (const dir of dirs) unarchiveThread(board, dir);
  addBoardLog(board, {
    type: 'note',
    session: tag,
    card: card.id,
    text: `Restored from ${ARCHIVE_DIR}/ to ${to}/ ${who(tag)}.`,
    now,
    asOwner: tag === OWNER,
  });
  return readCard(board, to, card.name);
}

const archivedThreadDirs = (board: string, cardId: string): string[] =>
  threadSummariesOf(archiveQuestionsDir(board))
    .filter((thread) => thread.card === cardId)
    .map((thread) => thread.dir);

/** Тред — в архив. Тред, который ждёт ответа владельца, архивировать нельзя: сначала ответ или «Игнорировать». */
export function archiveThread(board: string, dir: string): void {
  if (!THREAD_READ_RE.test(dir)) throw new Fail('invalid thread name');
  const from = join(board, 'questions', dir);
  if (!isRealDir(from)) throw new Fail(`thread not found: «${dir}»`);
  const waiting = listThreads(board).some((t) => t.dir === dir && !t.answered);
  if (waiting) {
    throw new Fail(`«${dir}» is waiting for the owner — answer it or ignore it before archiving`);
  }
  const to = join(archiveQuestionsDir(board), dir);
  if (existsSync(to)) throw new Fail(`«${dir}» is already in the archive`);
  ensureDir(archiveQuestionsDir(board));
  movePath(from, to);
}

export function unarchiveThread(board: string, dir: string): void {
  if (!THREAD_READ_RE.test(dir)) throw new Fail('invalid thread name');
  const from = join(archiveQuestionsDir(board), dir);
  if (!isRealDir(from)) throw new Fail(`thread not found in the archive: «${dir}»`);
  const to = join(board, 'questions', dir);
  if (existsSync(to)) throw new Fail(`«${dir}» is already on the board`);
  ensureDir(join(board, 'questions'));
  movePath(from, to);
}
