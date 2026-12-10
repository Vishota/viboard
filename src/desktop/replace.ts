// UD-68: обновление поверх работающей версии. Лаунчер (desktop/launcher.nsi), найдя программу запущенной,
// кладёт новую версию во временную папку и открывает её оттуда с `--replace <папка установки> --launcher <файл>`.
// Окно предлагает закрыть работающую и заменить её; после замены программа открывается из постоянного места.
// Здесь без electron — чтобы проверять тестами: разбор аргументов, закрытие процессов и сама замена.

import { execFile, spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ReplaceControl, ReplaceResult } from '../core/types.js';

/** Имя исполняемого файла оболочки: его процессы и ищем в папке установки. */
export const DESKTOP_EXE = 'viboard-desktop.exe';

export interface ReplaceArgs {
  /** Папка установки — оттуда работает заменяемая версия. */
  install: string;
  /** Файл-лаунчер, который открыл временную копию: он же ставит новую версию на место. */
  launcher: string;
  /** Папка временной копии — вокруг исполняемого файла этого процесса; при выходе убирается. */
  payload: string;
  /** Параметры файла-лаунчера — достаются установленной программе. */
  args: string[];
}

/** Чем открыли процесс: null — обычный запуск; invalid — с `--replace`, но не из временной папки. */
export type ReplaceStart = { args: ReplaceArgs } | { invalid: string } | null;

const real = (path: string): string => {
  try {
    return realpathSync.native(path);
  } catch {
    /* пути нет — как записан */
    return resolve(path);
  }
};

/** path лежит внутри root (и не равен ему)? */
const inside = (root: string, path: string): boolean => {
  const rel = relative(real(root), real(path));
  return rel !== '' && !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`);
};

function option(argv: readonly string[], name: string): { at: number; value: string } | null {
  const at = argv.indexOf(name);
  const value = at < 0 ? undefined : argv[at + 1];
  return value === undefined || value === '' || value.startsWith('--') ? null : { at, value };
}

/**
 * Аргументы временной копии. Она — только из своей папки во временном каталоге, и папка установки — не она и
 * не внутри неё: иначе при выходе она убрала бы за собой не своё. Обычной программой при таком старте прикидываться
 * нельзя — вышло бы то самое молчаливое «открыли старую».
 */
export function replaceArgs(argv: readonly string[], execPath: string, tmp: string): ReplaceStart {
  const install = option(argv, '--replace');
  const launcher = option(argv, '--launcher');
  if (install === null || launcher === null) return null;
  const payload = dirname(execPath);
  const copy = real(payload);
  const target = real(install.value);
  if (copy === target || !inside(tmp, copy) || inside(copy, target) || inside(target, copy)) {
    return {
      invalid: `the temporary copy must lie in the temp folder, and the install folder outside it: ${payload} and ${install.value}`,
    };
  }
  const own = new Set([install.at, install.at + 1, launcher.at, launcher.at + 1]);
  return {
    args: {
      install: resolve(install.value),
      launcher: resolve(launcher.value),
      payload,
      args: argv.filter((_item, at) => at > 0 && !own.has(at)),
    },
  };
}

/** Процессы, запущенные из папки. Настоящий — спрашивает у Windows; тесты подставляют свой. */
export interface Processes {
  list(dir: string): Promise<number[]>;
  kill(pid: number): void;
}

const quote = (text: string): string => text.replaceAll("'", "''");
const encoded = (script: string): string => Buffer.from(script, 'utf16le').toString('base64');
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** PowerShell без окна и без профиля; скрипт — в base64, чтобы кавычки пути ничего не сломали. */
function powershell<T>(script: string, parse: (out: string) => T): Promise<T> {
  return new Promise((done, fail) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(`$ErrorActionPreference = 'Stop'; ${script}`)],
      { windowsHide: true, timeout: 30_000, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error !== null) fail(new Error(stderr.trim() || error.message));
        else done(parse(stdout));
      },
    );
  });
}

/** Windows: у процессов с таким именем файла система знает путь — берём те, что запущены из папки. */
export function windowsProcesses(name = DESKTOP_EXE): Processes {
  return {
    list: (dir) =>
      powershell(
        `Get-CimInstance Win32_Process -Filter "Name='${quote(name)}'" | ` +
          `Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith('${quote(real(dir))}\\', 'OrdinalIgnoreCase') } | ` +
          `ForEach-Object { $_.ProcessId }`,
        (out) => out.split(/\r?\n/).flatMap((line) => (/^\d+$/u.test(line.trim()) ? [Number(line)] : [])),
      ),
    kill: (pid) => process.kill(pid),
  };
}

export interface Closed {
  ok: boolean;
  /** Процессы, которые остались работать. */
  left: number[];
  /** Система не ответила, работает ли программа; при живых процессах — пусто. */
  detail?: string;
}

/** Сколько ждать, пока закрытая программа уйдёт и отпустит файл. */
export const CLOSE_MS = 8000;
const CLOSE_STEP_MS = 300;

/** Можно ли открыть файл на запись — так же проверяет лаунчер; занятый файл заменить нельзя. */
export function fileFree(path: string): boolean {
  if (!existsSync(path)) return true;
  try {
    closeSync(openSync(path, 'r+'));
    return true;
  } catch {
    /* занят */
    return false;
  }
}

/**
 * Закрыть программу, работающую из папки: завершить её процессы и убедиться, что они ушли и файл программы
 * свободен. Убедиться — обязательно: Windows непредсказуема, «завершили» и «закрылась» — не одно и то же.
 */
export async function closeInstalled(dir: string, procs: Processes, waitMs = CLOSE_MS): Promise<Closed> {
  const exe = join(dir, DESKTOP_EXE);
  const list = async (): Promise<number[] | string> => {
    try {
      return await procs.list(dir);
    } catch (error) {
      return message(error);
    }
  };
  // свой процесс не трогаем, что бы ни сказал список
  const others = (pids: number[]): number[] => pids.filter((pid) => pid > 0 && pid !== process.pid);
  const first = await list();
  if (typeof first === 'string') return { ok: false, left: [], detail: first };
  let pids = others(first);
  const deadline = Date.now() + waitMs;
  for (;;) {
    for (const pid of pids) {
      try {
        procs.kill(pid);
      } catch {
        /* уже ушла */
      }
    }
    if (fileFree(exe)) {
      const again = await list();
      if (typeof again === 'string') return { ok: false, left: pids, detail: again };
      if (again.length === 0) return { ok: true, left: [] };
      pids = others(again);
    }
    if (Date.now() >= deadline) return { ok: false, left: pids };
    await sleep(CLOSE_STEP_MS);
  }
}

/** Сколько ждать файл-лаунчер: он может спросить про файрвол и ждать ответа Windows и владельца. */
export const RUN_MS = 10 * 60 * 1000;

function runLauncher(launcher: string, args: string[]): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(launcher, args, { stdio: 'ignore', windowsHide: true });
    // по таймауту лаунчер не убивается: на середине установки это оставило бы половину программы
    const timer = setTimeout(() => fail(new Error('the installer did not finish in time')), RUN_MS);
    child.once('error', (error) => {
      clearTimeout(timer);
      // причину читает хозяин в окне: «файла нет» вместо «spawn C:\… ENOENT»
      fail((error as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('file not found') : error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) done();
      else fail(new Error(`exit code ${code}`));
    });
  });
}

export interface ReplaceDeps {
  procs: Processes;
  /** Запустить файл-лаунчер и дождаться, пока он отработает. */
  run(launcher: string, args: string[]): Promise<void>;
  /** Установленная программа — та же, что эта копия. */
  sameFile(installed: string, own: string): boolean;
  /** Замена удалась: ответ ушёл интерфейсу, приложение выходит. */
  /** Сколько ждать, пока закрытая программа уйдёт; по умолчанию — CLOSE_MS. */
  waitMs?: number;
  done(): void;
}

/** Настоящая система: процессы и лаунчер — только на Windows. */
export function systemDeps(): Pick<ReplaceDeps, 'procs' | 'run' | 'sameFile'> {
  const noWindows: Processes = {
    list: () => Promise.reject(new Error('Windows only')),
    kill: () => undefined,
  };
  return {
    procs: process.platform === 'win32' ? windowsProcesses() : noWindows,
    run: runLauncher,
    // NSIS хранит время файла в данных и ставит его обеим копиям: совпали размер и время — файл тот же
    sameFile: (installed, own) => {
      try {
        const a = statSync(installed);
        const b = statSync(own);
        return a.size === b.size && a.mtimeMs === b.mtimeMs;
      } catch {
        /* установленной программы нет */
        return false;
      }
    },
  };
}

/** Замена работающей версии: закрыть её, запустить файл-лаунчер, убедиться, что программа на месте новая. */
export function createReplace(args: ReplaceArgs, deps: ReplaceDeps): ReplaceControl {
  let running: Promise<ReplaceResult> | null = null;
  return {
    info: () => ({ launcher: args.launcher }),
    replace: () =>
      (running ??= (async () => {
        // неудача открывает дорогу «Повторить»; успех — один на всю жизнь окна
        const failed = (result: ReplaceResult): ReplaceResult => {
          running = null;
          return result;
        };
        const exe = join(args.install, DESKTOP_EXE);
        const closed = await closeInstalled(args.install, deps.procs, deps.waitMs);
        if (!closed.ok) {
          return failed(
            closed.detail === undefined
              ? { ok: false, reason: 'processes', pids: closed.left }
              : { ok: false, reason: 'check', detail: closed.detail },
          );
        }
        try {
          await deps.run(args.launcher, args.args);
        } catch (error) {
          return failed({ ok: false, reason: 'start', detail: message(error) });
        }
        if (!deps.sameFile(exe, process.execPath)) return failed({ ok: false, reason: 'unchanged' });
        deps.done();
        return { ok: true };
      })()),
  };
}

/**
 * Убрать за собой папку временной копии. Пока программа работает, её файлы не удалить, а её дочерние процессы
 * уходят не сразу — поэтому с паузой и повторами: до полминуты, пока папка не исчезнет.
 */
export const removalScript = (dir: string): string => {
  const target = quote(real(dir));
  return `for ($i = 0; $i -lt 60 -and (Test-Path -LiteralPath '${target}'); $i++) { Start-Sleep -Milliseconds 500; Remove-Item -LiteralPath '${target}' -Recurse -Force -ErrorAction SilentlyContinue }`;
};

/**
 * Вызывается при выходе: скрипт дождётся, пока окно закроется, и удалит папку.
 * Отделяющимся запускается cmd, а не сам PowerShell: без консоли PowerShell молча выходит, ничего не сделав
 * (найдено вживую). cwd — вне папки: процесс, стоящий в ней, не дал бы её удалить, а лаунчер открывает копию,
 * стоя в этой папке.
 */
export function removePayload(dir: string): void {
  if (process.platform !== 'win32') return;
  spawn(
    'cmd.exe',
    ['/d', '/c', 'powershell.exe', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(removalScript(dir))],
    { detached: true, stdio: 'ignore', windowsHide: true, cwd: tmpdir() },
  ).unref();
}
