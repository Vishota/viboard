// Карточка 168: архив. Карточка уходит в архив вместе со своими тредами и возвращается в ту колонку,
// откуда ушла (слово владельца: вариант A). Архив — не колонка: ls, check и счётчики его не видят.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from '../../src/cli/args.js';
import { cmdFind, cmdLs, cmdShow, questionsText } from '../../src/cli/agent.js';
import { cmdArchive, cmdUnarchive } from '../../src/cli/manage.js';
import { instant } from '../../src/cli/main.js';
import { archiveThread, listArchive, unarchiveThread } from '../../src/core/archive.js';
import { ENV_BOARD, listCards, readColumns } from '../../src/core/board.js';
import { checkBoard } from '../../src/core/check.js';
import { Fail } from '../../src/core/errors.js';
import { addColumn, claim, createCard, deleteColumn, moveCard } from '../../src/core/ops.js';
import { PROTOCOL_DIR } from '../../src/core/paths.js';
import { initBoard } from '../../src/core/setup.js';
import type { Card } from '../../src/core/types.js';
import { handleJson, type ApiContext } from '../../src/server/api.js';

const root = mkdtempSync(join(tmpdir(), 'viboard-archive-'));
const board = join(root, 'board');
const hadBoard = process.env[ENV_BOARD];

/** Вывод команды построчно — console.log молчит. */
function output(command: () => number): string[] {
  const lines: string[] = [];
  const spy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    lines.push(String(line));
  });
  try {
    command();
  } finally {
    spy.mockRestore();
  }
  return lines;
}

/** Тред карточки: README агента и — по флагу — ответ владельца. */
function threadOf(id: string, answered: boolean, stamp = '2026-11-26T100000Z'): string {
  const dir = `${stamp}-aaaa1111-${id}-q`;
  const path = join(board, 'questions', dir);
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'README.md'), `---\nfrom: aaaa1111\ncard: ${id}\n---\n\nOption A or option B?`);
  if (answered) writeFileSync(join(path, 'answer.md'), '---\nfrom: aaaa1111\n---\n\nOption A.');
  return dir;
}

const boardLog = (): string =>
  readdirSync(join(board, 'log'))
    .map((f) => readFileSync(join(board, 'log', f), 'utf8'))
    .join('\n');

describe('архив (карточка 168)', () => {
  it('карточка без лока — в архив:/archive/ не колонка, ls и check её не видят', async () => {
    await initBoard({
      board,
      project: { name: 'T', path: root },
      protocolDir: PROTOCOL_DIR,
      version: '0.1.0-test',
      noGit: true,
    });
    process.env[ENV_BOARD] = board;
    const card = createCard(board, { project: 't', title: 'Old work', body: 'text' });
    moveCard(board, card.id, 'done', { session: 'aaaa1111', force: true });
    const lines = output(() => cmdArchive(parseArgs(['archive', card.id, '--session', 'aaaa1111'])));
    expect(lines).toEqual([`${card.name} → archive/ (from done/) — restore: viboard unarchive ${card.id}`]);
    // в архиве записано, откуда и когда карточка ушла
    const readme = readFileSync(join(board, 'archive', card.name, 'README.md'), 'utf8');
    expect(readme).toContain('archived_from: done\n');
    expect(readme).toMatch(/archived_at: "?\d{4}-\d{2}-\d{2}T/u);
    expect(listCards(board).some((c) => c.id === card.id)).toBe(false);
    expect(readColumns(board)).not.toContain('archive');
    expect(output(() => cmdLs(parseArgs(['ls']))).join('\n')).not.toContain(card.id);
    expect(
      checkBoard(board, { protocolVersion: '0.1.0-test' })
        .map((f) => f.text)
        .join('\n'),
    ).not.toContain('archive');
    expect(boardLog()).toContain('Archived from done/ to archive/ by session aaaa1111.');
    // колонкой archive не стать — и mv в неё не ходит
    expect(() => addColumn(board, 'archive')).toThrow(Fail);
    expect(() => addColumn(board, 'archive')).toThrow(/archive folder/u);
    expect(() => moveCard(board, '999-nothing', 'archive')).toThrow(Fail);
  });

  it('восстановление: в ту колонку, откуда ушла; ключи архива уходят из frontmatter', () => {
    const card = createCard(board, { project: 't', title: 'Round trip', body: 'text' });
    moveCard(board, card.id, 'review', { session: 'aaaa1111', force: true });
    output(() => cmdArchive(parseArgs(['archive', card.id])));
    const lines = output(() => cmdUnarchive(parseArgs(['unarchive', card.id])));
    expect(lines).toEqual([`${card.name} → review/`]);
    const readme = readFileSync(join(board, 'review', card.name, 'README.md'), 'utf8');
    expect(readme).not.toContain('archived_');
    expect(listCards(board).find((c) => c.id === card.id)?.column).toBe('review');
    expect(boardLog()).toContain(`Restored from archive/ to review/ by the owner.`);
    expect(existsSync(join(board, 'archive', card.name))).toBe(false);
  });

  it('колонки, откуда ушла карточка, больше нет — возвращается в todo/', () => {
    addColumn(board, 'later');
    const card = createCard(board, { project: 't', title: 'Someday', body: 'text' });
    moveCard(board, card.id, 'later', { session: 'aaaa1111', force: true });
    cmdArchive(parseArgs(['archive', card.id]));
    deleteColumn(board, 'later');
    expect(output(() => cmdUnarchive(parseArgs(['unarchive', card.id])))).toEqual([`${card.name} → todo/`]);
    expect(listCards(board).find((c) => c.id === card.id)?.column).toBe('todo');
  });

  it('занятую карточку архив не принимает', () => {
    const card = claim(board, createCard(board, { project: 't', title: 'In progress', body: 'text' }).id, 'aaaa1111');
    expect(() => cmdArchive(parseArgs(['archive', card.id]))).toThrow(/in progress \(lock-aaaa1111\)/u);
    expect(listCards(board).find((c) => c.id === card.id)?.column).toBe('doing');
    expect(existsSync(join(board, 'archive', card.name))).toBe(false);
  });

  it('вопрос без ответа не даёт архивировать карточку — до первого переноса', () => {
    const card = createCard(board, { project: 't', title: 'Open question', body: 'text' });
    const dir = threadOf(card.id, false);
    expect(() => cmdArchive(parseArgs(['archive', card.id]))).toThrow(/is waiting for the owner/u);
    expect(existsSync(join(board, 'archive', card.name))).toBe(false);
    expect(existsSync(join(board, 'questions', dir))).toBe(true);
    // и сам тред без ответа в архив не уходит
    expect(() => archiveThread(board, dir)).toThrow(/is waiting for the owner/u);
    expect(() => archiveThread(board, '../log')).toThrow(Fail);
  });

  it('карточка уходит в архив вместе с отвеченным тредом; show и find читают архив', () => {
    const card = createCard(board, { project: 't', title: 'With answer', body: 'text' });
    moveCard(board, card.id, 'done', { session: 'aaaa1111', force: true });
    const dir = threadOf(card.id, true);
    cmdArchive(parseArgs(['archive', card.id]));
    expect(existsSync(join(board, 'archive', 'questions', dir))).toBe(true);
    expect(listArchive(board).threads.map((t) => t.dir)).toEqual([dir]);
    expect(listArchive(board).threads[0]?.title).toBe('Option A or option B?');
    expect(listArchive(board).cards.map((c) => c.id)).toContain(card.id);
    // ls archive: карточки — с колонкой, затем треды
    const listed = output(() => cmdLs(parseArgs(['ls', 'archive']))).join('\n');
    expect(listed).toMatch(/archive \(\d+ cards, 1 threads\) — restore: viboard unarchive <id>/u);
    expect(listed).toMatch(new RegExp(`from done/\\s+.*With answer`, 'u'));
    expect(listed).toContain(`thread ${dir}  ·  ${card.id}  Option A or option B?`);
    // show: карточка читается из архива — агенту видно, где она и как вернуть
    const shown = output(() => cmdShow(parseArgs(['show', card.id]))).join('\n');
    expect(shown).toContain(`${card.name} · archive/ (from done/)`);
    expect(shown).toContain(`in the archive — restore: viboard unarchive ${card.id}`);
    expect(shown).toContain('(archived, answered by the owner)');
    expect(shown).toContain('Option A.');
    // тред живой карточки, ушедший в архив, show тоже печатает
    expect(questionsText(board, card.id)).toContain('(archived, answered by the owner)');
    expect(output(() => cmdFind(parseArgs(['find', card.id])))).toEqual([
      `${join(board, 'archive', card.name).replaceAll('\\', '/')}  (archive)`,
    ]);
    // восстановление возвращает и тред
    output(() => cmdUnarchive(parseArgs(['unarchive', card.id])));
    expect(existsSync(join(board, 'questions', dir))).toBe(true);
    expect(existsSync(join(board, 'archive', 'questions', dir))).toBe(false);
  });

  it('тред архивируется и возвращается сам; отвеченный — можно, без ответа — нет', () => {
    const card = createCard(board, { project: 't', title: 'Loose thread', body: 'text' });
    const dir = threadOf(card.id, true, '2026-11-27T090000Z');
    archiveThread(board, dir);
    expect(existsSync(join(board, 'questions', dir))).toBe(false);
    expect(listArchive(board).threads.map((t) => t.dir)).toContain(dir);
    // чужие треды архива не читаются: только треды своей карточки
    expect(questionsText(board, '999-nobody')).toBe('');
    unarchiveThread(board, dir);
    expect(existsSync(join(board, 'questions', dir))).toBe(true);
    expect(() => unarchiveThread(board, '2026-11-27T090000Z-aaaa1111-999-nobody-q')).toThrow(/thread not found/u);
  });

  it('нет карточки — подсказка; справка называет обе команды', () => {
    expect(() => cmdUnarchive(parseArgs(['unarchive', '999-nothing']))).toThrow(/card not found in the archive/u);
    expect(() => cmdArchive(parseArgs(['archive', '999-nothing']))).toThrow(/card not found/u);
    const help = instant(parseArgs(['--help'])) ?? '';
    expect(help).toContain('viboard ls [column | archive]');
    expect(help).toContain('viboard archive <id>');
    expect(help).toContain('viboard unarchive <id>');
  });

  it('сервер: архив в состоянии доски и четыре маршрута', async () => {
    const ctx: ApiContext = { board, version: '0.1.0-test', promptContext: { board, cli: 'viboard' } };
    const card: Card = createCard(board, { project: 't', title: 'Over API', body: 'text' });
    const dir = threadOf(card.id, true, '2026-11-28T090000Z');
    const none = new URLSearchParams();
    const state = (await handleJson(ctx, 'GET', '/api/state', none, {})) as { archive: { cards: unknown[] } };
    expect(state.archive.cards.length).toBeGreaterThan(0);
    const archived = await handleJson(ctx, 'POST', '/api/card/archive', none, { name: card.name });
    expect(archived).toEqual({
      card: {
        id: card.id,
        name: card.name,
        project: 't',
        priority: 3,
        title: 'Over API',
        labels: [],
        from: 'todo',
        archivedAt: expect.any(String),
      },
    });
    expect(existsSync(join(board, 'archive', 'questions', dir))).toBe(true);
    await expect(handleJson(ctx, 'POST', '/api/card/archive', none, { name: card.name })).rejects.toThrow(Fail);
    const thread = await handleJson(ctx, 'POST', '/api/thread/unarchive', none, { q: dir });
    expect(thread).toEqual({ q: dir });
    expect(() => archiveThread(board, dir)).not.toThrow(); // тред снова на доске — и снова уходит в архив
    const back = (await handleJson(ctx, 'POST', '/api/card/unarchive', none, { name: card.name })) as { card: Card };
    expect(back.card.column).toBe('todo');
    expect(existsSync(join(board, 'archive', card.name))).toBe(false);
    expect(await handleJson(ctx, 'POST', '/api/thread/archive', none, { q: dir })).toEqual({ q: dir });
    await expect(handleJson(ctx, 'POST', '/api/thread/archive', none, { q: 'no-such-thread' })).rejects.toThrow(Fail);
  });

  // Слово владельца (UD-64): архивирует он сам, агент — только по его слову. Чек-лист не подсказывает архив.
  it('check молчит про архив, сколько бы закрытых карточек ни накопилось', () => {
    for (let i = 0; i < 25; i++) {
      moveCard(board, createCard(board, { project: 't', title: `Closed ${i}`, body: 'text' }).id, 'done', {
        session: 'aaaa1111',
        force: true,
      });
    }
    expect(
      checkBoard(board, { protocolVersion: '0.1.0-test' })
        .map((x) => x.text)
        .join('\n'),
    ).not.toMatch(/archive/u);
  });

  // Правило звучит там, откуда его читает агент: в протоколе доски и в справке — у самой команды.
  it('протокол и справка говорят: архивирует владелец, агент — только по его слову', () => {
    const protocol = readFileSync(join(PROTOCOL_DIR, 'AGENTS.md'), 'utf8');
    expect(protocol).toContain('**The owner puts cards away:**');
    expect(protocol).toContain('never on your own initiative');
    expect(instant(parseArgs(['--help']))).toContain('only when the owner says so');
    // менеджер в проходе архив не предлагает
    expect(readFileSync(join(PROTOCOL_DIR, 'manager.md'), 'utf8')).not.toContain('viboard archive');
  });

  afterAll(() => {
    if (hadBoard === undefined) delete process.env[ENV_BOARD];
    else process.env[ENV_BOARD] = hadBoard;
    rmSync(root, { recursive: true, force: true });
  });
});
