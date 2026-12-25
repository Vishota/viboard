import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Fail } from '../../src/core/errors.js';
import { readConfig, writeConfig } from '../../src/core/home.js';
import {
  createNotifier,
  createdMs,
  messageText,
  notifyOnce,
  TELEGRAM_LIMIT,
  type Sender,
} from '../../src/core/notify.js';
import { ask, createCard } from '../../src/core/ops.js';
import { PROTOCOL_DIR } from '../../src/core/paths.js';
import { initBoard } from '../../src/core/setup.js';
import { createTelegramControl, type TelegramControl } from '../../src/core/telegram.js';
import type { Message, Side, Thread } from '../../src/core/types.js';
import {
  parseSendResult,
  sendText,
  setupToken,
  visendxCommand,
  VISENDX_ENV,
  type VisendxCommand,
} from '../../src/core/visendx.js';

// Карточка 186 (UD-65): новые сообщения агентов в чатах уходят в Telegram через внешнюю команду visendx.
// Настоящий Telegram здесь не вызывается ни разу: под командой — подделка, пишущая журнал.

const TAG = '41ae8240';
const T0 = Date.UTC(2026, 10, 23, 10, 0, 0);
const second = (s: number): number => T0 + s * 1000;

const msg = (side: Side, time: number | null, body: string, attachment: string | null = null): Message => ({
  side,
  session: side === 'user' ? 'user' : TAG,
  time,
  body,
  attachment,
  to: [],
});

/** Общий чат (без карточки): имя карточки спрашивать не нужно. */
const general = (messages: Message[]): Thread => {
  const created = '2026-11-23T100000Z';
  return {
    dir: `${created}-${TAG}--q`,
    card: '',
    created,
    answered: messages.some((m) => m.side === 'user'),
    lastFrom: 'agent',
    messages,
  };
};

const head = '«General chat» · agent 41ae8240\n\n';

function recorder(outcome: 'ok' | 'fail' = 'ok', delayMs = 0): { sent: string[]; sender: Sender } {
  const sent: string[] = [];
  return {
    sent,
    sender: async (text) => {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      sent.push(text);
      return outcome === 'ok' ? { ok: true } : { ok: false, error: 'network' };
    },
  };
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check: () => boolean, ms = 6000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('не дождались условия');
    await pause(20);
  }
}

interface Entry {
  args: string[];
  input: string;
}

/** Подделка visendx: настоящий запуск через node, журнал аргументов и stdin; файл-флаг — режим ошибки. */
function fakeVisendx(): { command: VisendxCommand; log: () => Entry[]; fail: (on: boolean) => void } {
  const dir = mkdtempSync(join(tmpdir(), 'viboard-fake-visendx-'));
  const script = join(dir, 'visendx.js');
  writeFileSync(
    script,
    `const fs = require('node:fs');
const path = require('node:path');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  fs.appendFileSync(path.join(__dirname, 'log.jsonl'), JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
  if (fs.existsSync(path.join(__dirname, 'fail'))) {
    console.log(JSON.stringify({ ok: false, error: 'bot token rejected', kind: 'auth' }));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, message_id: 42 }));
});
`,
  );
  const logFile = join(dir, 'log.jsonl');
  return {
    command: visendxCommand({ [VISENDX_ENV]: script }),
    log: () =>
      existsSync(logFile)
        ? readFileSync(logFile, 'utf8')
            .split('\n')
            .filter((line) => line !== '')
            .map((line) => JSON.parse(line) as Entry)
        : [],
    fail: (on) => {
      if (on) writeFileSync(join(dir, 'fail'), '');
      else rmSync(join(dir, 'fail'), { force: true });
    },
  };
}

const root = mkdtempSync(join(tmpdir(), 'viboard-telegram-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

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

describe('что уходит в Telegram (карточка 186)', () => {
  it('история и ответы владельца не уходят; новая запись агента — один раз', async () => {
    const chat = general([
      msg('agent', second(0), 'Первый вопрос'),
      msg('user', second(30), 'Ответ владельца'),
      msg('agent', second(60), 'Уточнение'),
    ]);
    const { sent, sender } = recorder();
    const marks = join(root, 'marks-1');
    await notifyOnce('', sender, second(50), marks, [chat]);
    expect(sent).toEqual([`${head}Уточнение`]);
    await notifyOnce('', sender, second(50), marks, [chat]);
    expect(sent).toHaveLength(1);
    expect(readdirSync(join(marks, chat.dir))).toHaveLength(1);
  });

  it('не ушло — метка снимается, следующий проход идёт с той же записи и по порядку', async () => {
    const chat = general([msg('agent', second(60), 'Первое'), msg('agent', second(61), 'Второе')]);
    const marks = join(root, 'marks-2');
    const failing = recorder('fail');
    await notifyOnce('', failing.sender, second(50), marks, [chat]);
    expect(failing.sent).toEqual([`${head}Первое`]); // второе не отправляется впереди первого
    expect(readdirSync(join(marks, chat.dir))).toEqual([]); // метка снята, повтор начнётся с «Первое»
    const { sent, sender } = recorder();
    await notifyOnce('', sender, second(50), marks, [chat]);
    expect(sent).toEqual([`${head}Первое`, `${head}Второе`]);
  });

  it('два процесса viboard на одной доске: каждая запись уходит один раз', async () => {
    const texts = ['Первое', 'Второе', 'Третье'].map((text) => `${head}${text}`);
    const chat = general([
      msg('agent', second(60), 'Первое'),
      msg('agent', second(61), 'Второе'),
      msg('agent', second(62), 'Третье'),
    ]);
    const a = recorder('ok', 15); // отправители «медленные»: пока один процесс отправляет, второй уже смотрит чат
    const b = recorder('ok', 15);
    const marks = join(root, 'marks-3');
    await Promise.all([
      notifyOnce('', a.sender, second(50), marks, [chat]),
      notifyOnce('', b.sender, second(50), marks, [chat]),
    ]);
    expect([...a.sent, ...b.sent].sort()).toEqual(texts.sort());
    expect(readdirSync(join(marks, chat.dir))).toHaveLength(3);
  });

  it('первое сообщение без времени — по времени чата; старый чат не всплывает', async () => {
    const old = general([msg('agent', null, 'Старый вопрос')]);
    const freshChat: Thread = {
      ...general([msg('agent', null, 'Новый вопрос')]),
      dir: `2026-12-03T120000Z-${TAG}--q`,
      created: '2026-12-03T120000Z',
    };
    const { sent, sender } = recorder();
    const since = Date.UTC(2026, 11, 3, 0, 0, 0);
    await notifyOnce('', sender, since, join(root, 'marks-4'), [old, freshChat]);
    expect(sent).toEqual([`${head}Новый вопрос`]);
    expect(createdMs(old)).toBe(T0);
    expect(createdMs({ ...old, created: 'yesterday' })).toBeNull();
  });

  it('текст: имя карточки, общий чат, вложение, длинное обрезается до лимита', async () => {
    const board = await fresh();
    const card = createCard(board, { project: 'app', title: 'Telegram из чатов', body: 'Сделать: уведомления' });
    const file = '2026-12-03T120000Z-41ae8240-att-shot.png';
    const shot = msg('agent', second(60), 'shot.png', file);
    const ofCard: Thread = { ...general([shot]), card: card.id, dir: `2026-11-23T100000Z-${TAG}-${card.id}-q` };
    expect(messageText(board, ofCard, shot)).toBe(
      `«Telegram из чатов» · agent ${TAG}\n\nshot.png\n\nAttachment: ${file}`,
    );
    expect(messageText(board, general([shot]), shot)).toBe(`${head}shot.png\n\nAttachment: ${file}`);
    expect(messageText(board, { ...general([shot]), card: '999-x' }, shot)).toContain('«999-x» · agent'); // карточки нет — её id
    const long = msg('agent', second(60), 'x'.repeat(TELEGRAM_LIMIT * 2));
    expect(messageText(board, general([long]), long)).toBe(`${head}${'x'.repeat(TELEGRAM_LIMIT)}`);
  });
});

describe('visendx — внешняя команда', () => {
  it('ответ --json читается по последней строке; не JSON — текст ошибки; тишина — «не ответил»', () => {
    expect(parseSendResult('{"ok":true,"message_id":7}\n')).toEqual({ ok: true, messageId: 7 });
    expect(parseSendResult('sending\n{"ok":false,"error":"bot token rejected","kind":"auth"}')).toEqual({
      ok: false,
      error: 'bot token rejected',
      kind: 'auth',
    });
    expect(parseSendResult('visendx: not configured')).toEqual({ ok: false, error: 'visendx: not configured' });
    expect(parseSendResult('')).toEqual({ ok: false, error: 'visendx did not answer' });
  });

  it('откуда команда: $VIBOARD_VISENDX — файл .js, путь или имя; иначе visendx из PATH', () => {
    const viaPath = process.platform === 'win32' ? { shell: true } : {};
    expect(visendxCommand({})).toEqual({ command: 'visendx', args: [], ...viaPath });
    expect(visendxCommand({ [VISENDX_ENV]: '  ' })).toEqual({ command: 'visendx', args: [], ...viaPath });
    expect(visendxCommand({ [VISENDX_ENV]: ' C:/tools/visend.js ' })).toEqual({
      command: process.execPath,
      args: ['C:/tools/visend.js'],
    });
    expect(visendxCommand({ [VISENDX_ENV]: '/usr/local/bin/visend' })).toEqual({
      command: '/usr/local/bin/visend',
      args: [],
    });
    expect(visendxCommand({ [VISENDX_ENV]: 'visend' })).toEqual({ command: 'visend', args: [], ...viaPath });
  });

  it('text: аргументы — text --json, текст — в stdin; ответ читается', async () => {
    const fake = fakeVisendx();
    expect(await sendText(fake.command, 'Привет\nвторая строка')).toEqual({ ok: true, messageId: 42 });
    expect(fake.log()).toEqual([{ args: ['text', '--json'], input: 'Привет\nвторая строка' }]);
  });

  it('setup --stdin: токен и chat id — строками stdin, в аргументах их нет', async () => {
    const fake = fakeVisendx();
    expect(await setupToken(fake.command, '000:fake', '@owner')).toEqual({ ok: true });
    await setupToken(fake.command, '000:fake', '');
    expect(fake.log()).toEqual([
      { args: ['setup', '--stdin'], input: '000:fake\n@owner\n' },
      { args: ['setup', '--stdin'], input: '000:fake\n' },
    ]);
  });

  it('visendx отвечает ошибкой — она уходит текстом; команду не запустить — говорится об этом', async () => {
    const fake = fakeVisendx();
    fake.fail(true);
    expect(await sendText(fake.command, 'x')).toEqual({ ok: false, error: 'bot token rejected' });
    expect((await setupToken(fake.command, '000:fake', '')).ok).toBe(false);
    const missing = { command: join(root, 'no-such-dir', 'visendx-missing.exe'), args: [] };
    expect(await sendText(missing, 'x')).toEqual({ ok: false, error: 'cannot start the visendx command' });
  });
});

describe('переключатель в окне настроек', () => {
  const home = mkdtempSync(join(tmpdir(), 'viboard-telegram-home-'));
  const hadHome = process.env.VIBOARD_HOME;
  const hadCommand = process.env[VISENDX_ENV];
  const controls: TelegramControl[] = [];
  beforeEach(() => {
    process.env.VIBOARD_HOME = home;
    writeConfig({});
    rmSync(join(home, 'telegram'), { recursive: true, force: true });
  });
  afterEach(() => controls.splice(0).forEach((control) => control.stop()));
  afterAll(() => {
    if (hadHome === undefined) delete process.env.VIBOARD_HOME;
    else process.env.VIBOARD_HOME = hadHome;
    if (hadCommand === undefined) delete process.env[VISENDX_ENV];
    else process.env.VISENDX_ENV = hadCommand;
    rmSync(home, { recursive: true, force: true });
  });

  const start = (board: string): TelegramControl => {
    const control = createTelegramControl(() => board, visendxCommand(), 20);
    controls.push(control);
    return control;
  };

  it('выключен; включение шлёт проверочную строку и запоминает выбор; новая запись агента уходит, старая и ответ владельца — нет', async () => {
    const board = await fresh();
    const card = createCard(board, { project: 'app', title: 'Telegram', body: 'Сделать: уведомления' });
    ask(board, card.id, TAG, 'Старый вопрос', { now: new Date(Date.now() - 60e3) }); // до включения — история
    const fake = fakeVisendx();
    process.env[VISENDX_ENV] = fake.command.args[0] ?? '';
    const control = start(board);

    expect(control.state()).toEqual({ on: false, lastError: null });
    expect(await control.set(true)).toEqual({ on: true, lastError: null });
    expect(readConfig()).toEqual({ telegram: true });
    expect(fake.log().map((entry) => entry.args)).toEqual([['text', '--json']]); // проверочная строка, не история

    const { thread } = ask(board, card.id, TAG, 'Новый вопрос: сколько столбцов?');
    await until(() => fake.log().some((entry) => entry.input.includes('Новый вопрос')));
    expect(thread).not.toBe('');
    expect(fake.log().map((entry) => entry.input)).toEqual([
      expect.any(String),
      `«Telegram» · agent ${TAG}\n\nНовый вопрос: сколько столбцов?`,
    ]);
    expect(fake.log().some((entry) => entry.input.includes('Старый вопрос'))).toBe(false);

    await control.set(false);
    expect(readConfig()).toEqual({ telegram: false });
    ask(board, card.id, TAG, 'Вопрос после выключения');
    await pause(150);
    expect(fake.log()).toHaveLength(2);
  });

  it('проверка не ушла — настройка не меняется; включённым переживает перезапуск, две копии не дублируют', async () => {
    const board = await fresh();
    const card = createCard(board, { project: 'app', title: 'Telegram', body: 'Сделать: уведомления' });
    const fake = fakeVisendx();
    process.env[VISENDX_ENV] = fake.command.args[0] ?? '';
    fake.fail(true);
    const control = start(board);
    await expect(control.set(true)).rejects.toThrow(Fail);
    expect(readConfig()).toEqual({});
    expect(control.state()).toEqual({ on: false, lastError: null });

    fake.fail(false);
    await control.set(true);
    const restarted = start(board); // config.json говорит «включено» — наблюдатель работает без переключателя
    expect(restarted.state().on).toBe(true);
    const text = 'Вопрос после перезапуска';
    ask(board, card.id, TAG, text);
    await until(() => fake.log().filter((entry) => entry.input.includes(text)).length > 0);
    await pause(150);
    expect(fake.log().filter((entry) => entry.input.includes(text))).toHaveLength(1);
  });

  it('запись не ушла — ошибка видна окну, на следующем проходе повторяется и ошибка снимается', async () => {
    const board = await fresh();
    const card = createCard(board, { project: 'app', title: 'Telegram', body: 'Сделать: уведомления' });
    const fake = fakeVisendx();
    process.env[VISENDX_ENV] = fake.command.args[0] ?? '';
    const control = start(board);
    await control.set(true);
    fake.fail(true);
    ask(board, card.id, TAG, 'Вопрос при поломке');
    await until(() => control.state().lastError === 'bot token rejected');
    fake.fail(false);
    await until(() => control.state().lastError === null); // повтор ушёл — ошибка снята
    expect(fake.log().some((entry) => entry.input.includes('Вопрос при поломке'))).toBe(true);
  });
});

describe('наблюдатель', () => {
  it('первый проход — сразу; после остановки ничего не уходит', async () => {
    const board = await fresh();
    const card = createCard(board, { project: 'app', title: 'Telegram', body: 'Сделать: уведомления' });
    const { sent, sender } = recorder();
    const notifier = createNotifier(() => board, sender, 15);
    ask(board, card.id, TAG, 'Вопрос при работающем наблюдателе');
    await until(() => sent.length === 1);
    expect(sent[0]).toBe(`«Telegram» · agent ${TAG}\n\nВопрос при работающем наблюдателе`);
    notifier.stop();
    ask(board, card.id, TAG, 'Вопрос после остановки');
    await pause(150);
    expect(sent).toHaveLength(1);
  });
});
