import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archiveThread } from '../../src/core/archive.js';
import { ask, createCard } from '../../src/core/ops.js';
import { PROTOCOL_DIR } from '../../src/core/paths.js';
import { READ_RE } from '../../src/core/names.js';
import { initBoard } from '../../src/core/setup.js';
import {
  addressTags,
  generalChat,
  markGeneralRead,
  postOwnerMessage,
  startGeneralChat,
  unreadGeneral,
} from '../../src/core/threads.js';
import { cmdInbox, cmdLs } from '../../src/cli/agent.js';
import { parseArgs } from '../../src/cli/args.js';
import { instant } from '../../src/cli/main.js';
import { promptSet } from '../../src/core/prompts.js';

// Карточка 231: общий чат — владелец пишет, не прерывая агентов; агенту непрочитанное приходит командой inbox.

const root = mkdtempSync(join(tmpdir(), 'viboard-general-'));
const hadSession = process.env.VIBOARD_SESSION;
afterAll(() => {
  if (hadSession === undefined) delete process.env.VIBOARD_SESSION;
  else process.env.VIBOARD_SESSION = hadSession;
  rmSync(root, { recursive: true, force: true });
});

let counter = 0;
async function fresh(): Promise<string> {
  const board = join(root, `board-${++counter}`);
  await initBoard({
    board,
    project: { name: 'Тест', path: root },
    protocolDir: PROTOCOL_DIR,
    version: '0.1.0-test',
    noGit: true,
  });
  return board;
}

const T0 = new Date('2026-12-01T10:00:00Z'); // в прошлом: отметка inbox пишется реальными часами
const at = (minutes: number): Date => new Date(T0.getTime() + minutes * 60e3);
const readMarks = (board: string, dir: string): string[] =>
  readdirSync(join(board, 'questions', dir))
    .filter((f) => READ_RE.test(f))
    .sort();

/** Общий чат с тремя сообщениями: сессии aaaa1111, всем и другой сессии cccc3333. */
async function chatBoard(): Promise<{ board: string; dir: string }> {
  const board = await fresh();
  const dir = startGeneralChat(board, 'Первая задача', ['aaaa1111'], { now: T0 });
  postOwnerMessage(board, dir, 'Всем: не трогайте релиз', undefined, { now: at(1) });
  postOwnerMessage(board, dir, 'CCCC: собери exe', ['cccc3333'], { now: at(2) });
  return { board, dir };
}

describe('общий чат: хранение', () => {
  it('начинает владелец первым сообщением — тред без карточки; второй чат — отказ', async () => {
    const board = await fresh();
    const dir = startGeneralChat(board, 'Первая задача', ['aaaa1111', 'BBBB2222', 'aaaa1111'], { now: T0 });
    expect(dir).toBe('2026-12-01T100000Z-owner---q');
    const readme = readFileSync(join(board, 'questions', dir, 'README.md'), 'utf8');
    expect(readme).toContain('from: owner\n');
    expect(readme).toContain('to: [aaaa1111, bbbb2222]\n');
    expect(generalChat(board)).toMatchObject({ dir, card: '', answered: true, lastFrom: 'user' });
    expect(generalChat(board)?.messages).toEqual([
      {
        side: 'user',
        session: 'owner',
        time: T0.getTime(),
        body: 'Первая задача',
        attachment: null,
        to: ['aaaa1111', 'bbbb2222'],
      },
    ]);
    expect(() => startGeneralChat(board, 'Ещё один')).toThrow(/already exists/u);
  });

  it('дальнейшие сообщения — msg-файлы с адресатами; без адресатов — всем; в чате владельца answer.md не пишется', async () => {
    const board = await fresh();
    const dir = startGeneralChat(board, 'Начало', undefined, { now: T0 });
    expect(readFileSync(join(board, 'questions', dir, 'README.md'), 'utf8')).not.toContain('to:');

    const file = postOwnerMessage(board, dir, 'Всем привет', undefined, { now: at(1) });
    expect(file).toBe('2026-12-01T100100Z-owner-msg.md');
    const second = postOwnerMessage(board, dir, 'Только тебе', ['cccc3333'], { now: at(2) });
    expect(readFileSync(join(board, 'questions', dir, second), 'utf8')).toContain('to: [cccc3333]\n');
    expect(readdirSync(join(board, 'questions', dir))).not.toContain('answer.md');

    expect(generalChat(board)?.messages.map((m) => [m.body, m.to])).toEqual([
      ['Начало', []],
      ['Всем привет', []],
      ['Только тебе', ['cccc3333']],
    ]);
  });

  it('в ветке карточки адресатов нет: отказ; обычный ответ — как раньше, в answer.md', async () => {
    const board = await fresh();
    const card = createCard(board, { project: 'test', title: 'Asked', body: 'text' });
    const { thread } = ask(board, card.id, 'aaaa1111', 'A or B?', { now: T0 });
    expect(() => postOwnerMessage(board, thread, 'A.', ['aaaa1111'])).toThrow(/only for the general chat/u);
    expect(postOwnerMessage(board, thread, 'A.')).toBe('answer.md');
  });

  it('адресаты: теги сессий, нижний регистр, без повторов; владелец и лишнее — отказ; не больше 12', () => {
    expect(addressTags(undefined)).toEqual([]);
    expect(addressTags(['aaaa1111', 'AAAA1111'])).toEqual(['aaaa1111']);
    expect(addressTags(['sess_1234abcd-rest'])).toEqual(['1234abcd']);
    expect(() => addressTags('aaaa1111')).toThrow(/list of session tags/u);
    expect(() => addressTags(['owner'])).toThrow(/reserved/u);
    expect(() => addressTags([42])).toThrow(/list of session tags/u);
    const many = Array.from({ length: 13 }, (_, i) => `tag${String(i).padStart(4, '0')}`);
    expect(addressTags(many.slice(0, 12))).toHaveLength(12);
    expect(() => addressTags(many)).toThrow(/at most 12/u);
  });

  it('чат в архиве — как нет чата: его можно начать заново', async () => {
    const board = await fresh();
    expect(generalChat(board)).toBeNull();
    const dir = startGeneralChat(board, 'Начало', undefined, { now: T0 });
    archiveThread(board, dir);
    expect(generalChat(board)).toBeNull();
    expect(startGeneralChat(board, 'Заново')).not.toBe(dir);
  });
});

describe('общий чат: непрочитанное сессии', () => {
  it('первое чтение: адресованное тебе и всем; другим — посчитано; отметка одна на сессию', async () => {
    const { board, dir } = await chatBoard();
    expect(unreadGeneral(board, 'aaaa1111')).toMatchObject({ fresh: true, skipped: 1 });
    expect(unreadGeneral(board, 'aaaa1111').items.map((i) => [i.message.body, i.forYou])).toEqual([
      ['Первая задача', 'you'],
      ['Всем: не трогайте релиз', 'all'],
    ]);
    // сессии cccc3333 адресовано своё; чужое с пометкой ей не печатается при первом чтении
    expect(unreadGeneral(board, 'cccc3333').items.map((i) => [i.message.body, i.forYou])).toEqual([
      ['Всем: не трогайте релиз', 'all'],
      ['CCCC: собери exe', 'you'],
    ]);
    // сессии, которой ничего не адресовано, — только «всем»
    expect(unreadGeneral(board, 'bbbb2222').items.map((i) => i.forYou)).toEqual(['all']);

    markGeneralRead(board, 'aaaa1111', { now: at(5) });
    expect(readMarks(board, dir)).toEqual(['2026-12-01T100500Z-aaaa1111-read']);
    expect(unreadGeneral(board, 'aaaa1111')).toEqual({
      thread: expect.anything(),
      items: [],
      fresh: false,
      skipped: 0,
    });
  });

  it('после прочтения сообщение другой сессии приходит с пометкой «не тебе»; у каждой сессии своя отметка', async () => {
    const { board, dir } = await chatBoard();
    markGeneralRead(board, 'aaaa1111', { now: at(5) });
    postOwnerMessage(board, dir, 'CCCC: теперь ты', ['cccc3333'], { now: at(6) });

    const later = unreadGeneral(board, 'aaaa1111');
    expect(later.items.map((i) => [i.message.body, i.forYou])).toEqual([['CCCC: теперь ты', 'other']]);
    markGeneralRead(board, 'cccc3333', { now: at(7) });
    expect(readMarks(board, dir)).toEqual(['2026-12-01T100500Z-aaaa1111-read', '2026-12-01T100700Z-cccc3333-read']);
  });

  it('повторная отметка заменяет прежнюю; без общего чата отметить нечего', async () => {
    const { board, dir } = await chatBoard();
    markGeneralRead(board, 'aaaa1111', { now: at(5) });
    markGeneralRead(board, 'aaaa1111', { now: at(9) });
    expect(readMarks(board, dir)).toEqual(['2026-12-01T100900Z-aaaa1111-read']);

    const empty = await fresh();
    expect(() => markGeneralRead(empty, 'aaaa1111', { now: at(5) })).not.toThrow();
    expect(unreadGeneral(empty, 'aaaa1111')).toEqual({ thread: null, items: [], fresh: false, skipped: 0 });
  });
});

describe('viboard inbox и строка в ls', () => {
  let lines: string[] = [];
  beforeEach(() => {
    delete process.env.VIBOARD_SESSION; // тег — только явным --session
    lines = [];
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const run = (argv: string[], board: string, session?: string): string => {
    lines = []; // вывод одной команды
    const args = parseArgs([...argv, '--board', board, ...(session === undefined ? [] : ['--session', session])]);
    if (argv[0] === 'inbox') cmdInbox(args);
    else if (argv[0] === 'ls') cmdLs(args);
    else throw new Error(`unknown ${argv[0]}`);
    return lines.join('\n');
  };

  it('первое чтение печатает адресованное тебе и всем и помечает прочитанным; повтор — пусто', async () => {
    const { board, dir } = await chatBoard();
    expect(run(['inbox'], board, 'aaaa1111')).toBe(
      [
        'general chat — 3 unread message(s) from the owner:',
        '',
        '2026-12-01 10:00:00 UTC · owner · to you (aaaa1111)',
        '  Первая задача',
        '',
        '2026-12-01 10:01:00 UTC · owner · to everyone',
        '  Всем: не трогайте релиз',
        '',
        '1 message(s) addressed to other sessions are not printed on the first read; new ones come with a note. The whole chat: viboard inbox --all',
      ].join('\n'),
    );
    expect(readMarks(board, dir)).toEqual([expect.stringMatching(/-aaaa1111-read$/u)]);
    expect(run(['inbox'], board, 'aaaa1111')).toBe('general chat: no unread messages from the owner');
  });

  it('сообщение другой сессии после прочтения — с пометкой, что это может быть не тебе', async () => {
    const { board, dir } = await chatBoard();
    markGeneralRead(board, 'aaaa1111', { now: at(5) }); // прочитано до сообщения ниже
    postOwnerMessage(board, dir, 'CCCC: теперь ты\nи ещё', ['cccc3333', 'dddd4444'], { now: at(6) });
    expect(run(['inbox'], board, 'aaaa1111')).toBe(
      [
        'general chat — 1 unread message(s) from the owner:',
        '',
        '2026-12-01 10:06:00 UTC · owner · to cccc3333, dddd4444 — not you: general conversation, it may not be for you',
        '  CCCC: теперь ты',
        '  и ещё',
      ].join('\n'),
    );
  });

  it('--all — весь чат как есть, ничего не помечается', async () => {
    const { board, dir } = await chatBoard();
    const out = run(['inbox', '--all'], board, 'bbbb2222');
    expect(out).toContain('general chat — the whole chat, 3 message(s):');
    expect(out).toContain('10:02:00 UTC · owner · to cccc3333 — not you: general conversation, it may not be for you');
    expect(out).toContain('CCCC: собери exe');
    expect(readMarks(board, dir)).toEqual([]);
  });

  it('ls показывает над доской число непрочитанных; без сессии строки нет', async () => {
    const { board } = await chatBoard();
    expect(run(['ls'], board, 'aaaa1111').split('\n')[0]).toBe(
      'general chat: 3 unread message(s) from the owner — viboard inbox',
    );
    expect(run(['ls', 'todo'], board, 'bbbb2222')).toContain('general chat: 3 unread');
    expect(run(['ls'], board)).not.toContain('general chat');
    run(['inbox'], board, 'aaaa1111');
    expect(run(['ls'], board, 'aaaa1111')).not.toContain('general chat');
  });

  it('общего чата нет — прямая фраза; без тега сессии — объяснение', async () => {
    const board = await fresh();
    expect(run(['inbox'], board, 'aaaa1111')).toBe(
      'general chat: the owner has not started it — there are no messages',
    );
    // подсказка о новом теге — один раз (вживую печаталась дважды: её пишет и ядро, и разбор флага)
    expect(() => run(['inbox'], board)).toThrow(
      /^a session tag is required: --session <tag>; new tag — viboard session$/u,
    );
  });

  it('протокол, справка и задание для новой сессии говорят об общем чате', () => {
    const protocol = readFileSync(join(PROTOCOL_DIR, 'AGENTS.md'), 'utf8');
    expect(protocol).toContain('**The general chat.**');
    expect(protocol).toContain('`viboard inbox`');
    expect(instant(parseArgs(['--help']))).toContain('viboard inbox [--all]');
    const prompts = promptSet({ board: 'C:/boards/demo', cli: 'viboard' });
    for (const text of Object.values(prompts).filter((text) => text.includes('session tag'))) {
      expect(text, 'задание для сессии').toContain('viboard inbox');
    }
    expect(instant(parseArgs(['help']))).toContain('4. viboard inbox');
  });
});
