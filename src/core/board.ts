// Чтение доски: где она, какие колонки и проекты, какие карточки. Пишет — ops.ts.
// Доска — данные, не документация: всё здесь — проекция файловой системы (аксиома А1).

import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { unquote, metaStr, parseDoc, type Doc } from './frontmatter.js';
import { isRealDir, isRealFile, listDirs, listFiles, mtimeMs, readText, writeAtomic } from './fs.js';
import {
  APP,
  ARCHIVE_DIR,
  LABELS_FILE,
  LABEL_RE,
  ID_RE,
  LEGACY_LOCK,
  LOCAL_PROJECTS_FILE,
  LOCK,
  cardName,
  parseCardName,
  parseEntryName,
  parseLegacyCardName,
  type Verdict,
} from './names.js';
import type { Card, CardSummary, LogEntry, Project } from './types.js';
import { Fail } from './errors.js';

export const DEFAULT_COLUMNS = ['backlog', 'todo', 'doing', 'blocked', 'review', 'done'];
/** Каталоги доски, которые не колонки. */
const NOT_COLUMNS = new Set(['questions', 'log', 'templates', ARCHIVE_DIR]);
export const COLUMN_RE = /^[a-z][a-z0-9-]{1,23}$/;
export const ENV_BOARD = `${APP}_BOARD`.toUpperCase();

export const defaultBoard = (): string => join(configDir(), 'board');
// $VIBOARD_HOME переносит настройки (config.json, run/) — нужно тестам и переносимой exe-версии.
export const configDir = (): string => process.env[`${APP}_HOME`.toUpperCase()] || join(homedir(), `.${APP}`);

export const isBoard = (path: string): boolean =>
  isRealFile(join(path, 'columns.yml')) || isRealDir(join(path, 'todo'));

export function readColumns(board: string): string[] {
  let listed: string[] = [];
  const yml = readText(join(board, 'columns.yml'));
  if (yml !== null) {
    listed = yml
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#') && COLUMN_RE.test(l));
  }
  const disk = listDirs(board).filter((n) => !NOT_COLUMNS.has(n) && COLUMN_RE.test(n));
  return [...new Set([...listed, ...disk])];
}

export function writeColumns(board: string, columns: string[]): void {
  const head =
    '# Board columns from left to right, one per line.\n# Names are directory names; the UI adds and removes empty ones.\n';
  writeAtomic(join(board, 'columns.yml'), `${head}${columns.join('\n')}\n`);
}

/** Ярлыки доски — известный список, labels.yml в корне (карточка 059). */
export function readLabels(board: string): string[] {
  const text = readText(join(board, LABELS_FILE));
  if (text === null) return [];
  return [
    ...new Set(
      text
        .split(/\r?\n/u)
        .map((line) => line.replace(/^\s*-\s*/u, '').trim())
        .filter((line) => line !== '' && !line.startsWith('#') && LABEL_RE.test(line)),
    ),
  ];
}

export function writeLabels(board: string, labels: string[]): void {
  const head =
    '# Known labels of the board, one per line ("- name"). A card takes them in the frontmatter: labels: [...].\n';
  writeAtomic(join(board, LABELS_FILE), head + labels.map((name) => `- ${name}`).join('\n') + '\n');
}

function parseProjects(text: string): Project[] {
  const out: Project[] = [];
  let cur: Project | null = null;
  for (const line of text.split(/\r?\n/)) {
    const top = /^([A-Za-z0-9._-]+):\s*$/.exec(line);
    if (top?.[1]) {
      cur = { id: top[1], name: top[1], path: '' };
      out.push(cur);
      continue;
    }
    const kv = /^\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (kv?.[1] && kv[2] !== undefined && cur) {
      if (kv[1] === 'name') cur.name = unquote(kv[2]) || cur.id;
      else if (kv[1] === 'path') cur.path = unquote(kv[2]);
    }
  }
  return out;
}

/** Проекты доски — только projects.yml: так их перечитывает и перезаписывает addProject, путь устройства
 *  не должен попасть в общий файл. Глазами этого устройства — readDeviceProjects. */
export function readProjects(board: string): Project[] {
  const text = readText(join(board, 'projects.yml'));
  return text === null ? [] : parseProjects(text);
}

/** Каталоги проектов на этом устройстве (UD-73): id → путь из projects.local.yml; файла нет — пусто. */
export function readLocalPaths(board: string): Map<string, string> {
  const text = readText(join(board, LOCAL_PROJECTS_FILE));
  return new Map((text === null ? [] : parseProjects(text)).map((p) => [p.id, p.path]));
}

/** Проекты глазами этого устройства (UD-73): путь из projects.local.yml побеждает; проекта в нём нет — путь доски. */
export function readDeviceProjects(board: string): Project[] {
  const local = readLocalPaths(board);
  return readProjects(board).map((p) => {
    const path = local.get(p.id);
    return path === undefined ? p : { ...p, path };
  });
}

export function writeProjects(board: string, projects: Project[]): void {
  const head =
    '# Board projects: id → name, path. path is the directory where an agent works on the project cards.\n# A device with its own folder keeps it in projects.local.yml — that path wins.\n';
  const body = projects
    .map((p) => `${p.id}:\n  name: ${JSON.stringify(p.name)}\n  path: ${JSON.stringify(p.path)}\n`)
    .join('\n');
  writeAtomic(join(board, 'projects.yml'), `${head}\n${body}`);
}

/** Приоритет — из frontmatter; для старой папки без поля в README — из её имени. Найдено тестом: пустого поля
 *  metaInt не замечал и отдавал 0. */
function cardPriority(doc: Doc, fromName: number | undefined): number {
  const raw = metaStr(doc, 'priority');
  const n = Number(raw);
  return raw !== '' && Number.isFinite(n) ? n : (fromName ?? 3);
}

export function readCard(board: string, column: string, name: string): Card {
  const dir = join(board, column, name);
  const doc = parseDoc(readText(join(dir, 'README.md')) ?? '');
  const parts = parseCardName(name);
  // прежний формат имени с приоритетом (UD-40): значения из имени — запасные, пока frontmatter молчит
  const legacy = parseLegacyCardName(name);
  const fmId = metaStr(doc, 'id');
  const id = ID_RE.test(fmId) ? fmId : (parts?.id ?? name);
  let lockedBy: string | null = null;
  let lockedAt: number | null = null;
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const tag = [LOCK, LEGACY_LOCK].find((p) => e.name.startsWith(p));
      if (tag && e.name.length > tag.length) {
        lockedBy = e.name.slice(tag.length);
        lockedAt = mtimeMs(join(dir, e.name));
        break;
      }
    }
  } catch {
    /* каталога нет — пустые списки */
  }
  return {
    board,
    column,
    dir,
    name,
    id,
    slug: id.replace(/^\d+-/u, ''),
    project: metaStr(doc, 'project', parts?.project ?? legacy?.project ?? ''),
    priority: cardPriority(doc, legacy?.priority),
    title: metaStr(doc, 'title'),
    meta: Object.fromEntries(doc.fields.map((f) => [f.key, f.value])),
    body: doc.body,
    lockedBy,
    lockedAt,
    log: listFiles(join(dir, 'log')).filter((f) => f.endsWith('.md')),
    assets: listFiles(join(dir, 'assets')),
    labels: labelsOf(doc),
  };
}

const isCardLike = (name: string): boolean =>
  parseCardName(name) !== null || parseLegacyCardName(name) !== null || /^\d{3,}-/u.test(name);

/** Каталоги-«призраки»: выглядят как карточки, но без README — остаток старого пути после переименования. */
export function listGhosts(board: string): { column: string; name: string; dir: string; id: string }[] {
  const out: { column: string; name: string; dir: string; id: string }[] = [];
  for (const column of readColumns(board)) {
    for (const name of listDirs(join(board, column))) {
      const dir = join(board, column, name);
      if (isCardLike(name) && !isRealFile(join(dir, 'README.md'))) {
        out.push({ column, name, dir, id: parseCardName(name)?.id ?? parseLegacyCardName(name)?.id ?? name });
      }
    }
  }
  return out;
}

/** Папку карточки могли переименовать (смена приоритета) или увести в другую колонку, пока держатель
 * держал старый путь. Запись по мёртвому пути пересоздала бы старую папку — и появились бы два каталога с одним id. */
export function assertAlive(card: Card): void {
  if (!isRealDir(card.dir)) {
    throw new Fail(
      `${card.id}: its folder was renamed or moved — find it again before writing: viboard find ${card.id}`,
    );
  }
}

/** Все карточки всех колонок; внутри колонки — по имени (проект → приоритет → id). */
export function listCards(board: string): Card[] {
  const out: Card[] = [];
  for (const column of readColumns(board)) {
    for (const name of listDirs(join(board, column))) {
      // новый формат <проект>-P<n>-<NNN>-<слаг> и старый <NNN>-<слаг>; каталог без README — не карточка (призрак)
      if (isCardLike(name) && isRealFile(join(board, column, name, 'README.md'))) {
        out.push(readCard(board, column, name));
      }
    }
  }
  return out;
}

/** Карточки по id, точному имени или фрагменту имени (путь карточки не кэшируется). */
export function findCards(board: string, ref: string): Card[] {
  const r = ref.trim();
  if (!r || /[/\\]/u.test(r)) throw new Fail('expected a card id or a name fragment — without a path');
  const all = listCards(board);
  // точное имя папки уникально всегда — оно побеждает id: два каталога с одним id не ломают обращение по имени
  const exactName = all.filter((c) => c.name === r);
  if (exactName.length > 0) return exactName;
  const exactId = all.filter((c) => c.id === r);
  if (exactId.length > 0) return exactId;
  return all.filter((c) => c.name.includes(r) || c.id.includes(r));
}

/** Ровно одна карточка — иначе ошибка с подсказкой, что уточнить. */
export function oneCard(board: string, ref: string): Card {
  const hits = findCards(board, ref);
  const first = hits[0];
  if (hits.length === 1 && first) return first;
  if (hits.length === 0) throw new Fail(`card not found: «${ref}» — viboard ls lists the board`);
  throw new Fail(
    `«${ref}» matches several cards — one id, several folders (viboard check lists them). Use the full folder name:\n  ${hits.map((c) => c.name).join('\n  ')}`,
  );
}

/** Ярлыки из frontmatter: только строки с правильными именами (карточка 059). */
const labelsOf = (doc: Doc): string[] => {
  const v = doc.fields.find((f) => f.key === 'labels')?.value;
  return Array.isArray(v) ? v.filter((x): x is string => LABEL_RE.test(x)) : [];
};

/** Владелец ответил на вопрос агента: в логе карточки есть запись answer (карточка 057, UD-45). */
export const isAnswered = (c: Card): boolean => c.log.some((file) => file.endsWith('-answer.md'));

/** Последняя запись лога карточки — из имени файла; записей нет — null. */
const lastEntryOf = (c: Card): CardSummary['lastEntry'] => {
  const file = c.log.at(-1);
  const name = file === undefined ? null : parseEntryName(file);
  return name === null ? null : { time: name.time, tag: name.tag, type: name.kind };
};

export const summaryOf = (c: Card): CardSummary => ({
  name: c.name,
  id: c.id,
  slug: c.slug,
  column: c.column,
  project: c.project,
  priority: c.priority,
  title: c.title,
  lockedBy: c.lockedBy,
  lockedAt: c.lockedAt,
  assets: c.assets.length,
  log: c.log.length,
  answered: isAnswered(c),
  labels: c.labels,
  lastEntry: lastEntryOf(c),
});

export const readCardDoc = (card: Card): Doc => parseDoc(readText(join(card.dir, 'README.md')) ?? '');

/** Как должна назляться карточка по её frontmatter. */
export const expectedName = (card: Card): string => cardName(card.project, card.id);

const VERDICTS: readonly Verdict[] = ['ready', 'pass', 'fail'];

/** Записи log/ карточки с текстом, по времени (имя файла). */
export function readEntries(card: Card): LogEntry[] {
  return card.log
    .map((file): LogEntry => {
      const name = parseEntryName(file);
      const doc = parseDoc(readText(join(card.dir, 'log', file)) ?? '');
      const verdict = metaStr(doc, 'verdict');
      return {
        file,
        time: name?.time ?? '',
        tag: name?.tag ?? metaStr(doc, 'session'),
        type: name?.kind ?? metaStr(doc, 'type'),
        card: card.id,
        verdict: VERDICTS.find((v) => v === verdict) ?? null,
        text: doc.body,
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}
