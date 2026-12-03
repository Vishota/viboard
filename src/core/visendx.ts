// Карточка 186 (UD-65): уведомления в Telegram идут через visendx — внешнюю команду владельца.
// viboard про токен не знает: установка — `visend setup --stdin` (токен в stdin), отправка — текст в stdin.

import { spawn } from 'node:child_process';

/** Как запустить visendx: $VIBOARD_VISENDX — путь к bin-файлу .js, путь к команде или имя команды; иначе visendx из PATH. */
export interface VisendxCommand {
  command: string;
  args: string[];
  /** Windows ищет visendx.cmd через PATH: нужен cmd. Аргументы — наши постоянные, текст идёт через stdin. */
  shell?: boolean;
}

export const VISENDX_ENV = 'VIBOARD_VISENDX';

/** Имя команды без пути — как visendx по умолчанию: через PATH. */
const bare = (name: string): VisendxCommand => ({
  command: name,
  args: [],
  ...(process.platform === 'win32' ? { shell: true } : {}),
});

export function visendxCommand(env: NodeJS.ProcessEnv = process.env): VisendxCommand {
  const given = env[VISENDX_ENV]?.trim();
  if (given === undefined || given === '') return bare('visendx');
  if (given.toLowerCase().endsWith('.js')) return { command: process.execPath, args: [given] };
  if (given.includes('/') || given.includes('\\')) return { command: given, args: [] };
  return bare(given);
}

export interface VisendxResult {
  ok: boolean;
  messageId?: number;
  /** Текст ошибки — без токена: visendx маскирует его сам. */
  error?: string;
  kind?: string;
}

/** Одна строка JSON от `--json`; не JSON — целиком как текст ошибки. */
export function parseSendResult(stdout: string): VisendxResult {
  const line = stdout.trim().split('\n').pop() ?? '';
  try {
    const value: unknown = JSON.parse(line);
    if (typeof value === 'object' && value !== null && 'ok' in value) {
      const parsed = value as { ok?: unknown; message_id?: unknown; error?: unknown; kind?: unknown };
      return {
        ok: parsed.ok === true,
        ...(typeof parsed.message_id === 'number' ? { messageId: parsed.message_id } : {}),
        ...(typeof parsed.error === 'string' ? { error: parsed.error } : {}),
        ...(typeof parsed.kind === 'string' ? { kind: parsed.kind } : {}),
      };
    }
  } catch {
    /* не JSON — ниже целиком */
  }
  return { ok: false, error: line === '' ? 'visendx did not answer' : line };
}

interface RunOutput {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Команду не удалось запустить (нет в PATH, нет прав) — текст ошибки операционной системы. */
  spawnError?: string;
}

/** Запуск с текстом в stdin; таймаут убивает процесс — ответа не будет. */
function run(command: VisendxCommand, args: string[], input: string, timeoutMs: number): Promise<RunOutput> {
  return new Promise((resolve) => {
    const child = spawn(command.command, [...command.args, ...args], {
      shell: command.shell === true,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr, spawnError: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    // команда могла выйти, не прочитав stdin (не настроена) — это не наша ошибка
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

const firstLine = (text: string): string => text.trim().split('\n')[0] ?? '';

const NOT_STARTED = 'cannot start the visendx command';

/** Нет ни JSON, ни stderr — остаётся код завершения (null — убиты по таймауту). */
function exitError(out: RunOutput): string {
  return (
    firstLine(out.stderr) ??
    (out.code === null ? 'visendx did not answer in time' : `visendx exit code ${String(out.code)}`)
  );
}

/** Отправить текст: `visendx text --json`, текст — в stdin. */
export async function sendText(command: VisendxCommand, text: string): Promise<VisendxResult> {
  const out = await run(command, ['text', '--json'], text, 30000);
  if (out.spawnError !== undefined) return { ok: false, error: NOT_STARTED };
  const parsed = parseSendResult(out.stdout);
  if (out.code === 0 && parsed.ok) return parsed;
  return { ok: false, error: parsed.error ?? exitError(out) };
}

/** Передать токен visendx: `visendx setup --stdin` — токен (и, если дан, chat id) в stdin, никогда в аргументах. */
export async function setupToken(command: VisendxCommand, token: string, chatId: string): Promise<VisendxResult> {
  const input = chatId === '' ? `${token}\n` : `${token}\n${chatId}\n`;
  const out = await run(command, ['setup', '--stdin'], input, 150000); // ожидание /start у visendx — до 120 с
  if (out.spawnError !== undefined) return { ok: false, error: NOT_STARTED };
  if (out.code === 0) return { ok: true };
  return { ok: false, error: exitError(out) };
}
