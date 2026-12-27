import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, describe, expect, it } from 'vitest';

import {
  closeInstalled,
  createReplace,
  fileFree,
  removalScript,
  removePayload,
  replaceArgs,
  systemDeps,
  windowsProcesses,
  type Processes,
  type ReplaceArgs,
  type ReplaceDeps,
} from '../../src/desktop/replace.js';

// UD-68: обновление поверх работающей версии — аргументы временной копии, закрытие процессов с проверкой
// и сама замена. По-настоящему убитый процесс — только в тесте с настоящим процессом (ниже), остальное — подставное.

const home = mkdtempSync(join(tmpdir(), 'viboard-replace-'));
const payload = join(home, 'viboard-desktop-update');
const install = join(home, 'install');
const exec = join(payload, 'viboard-desktop.exe');
afterAll(() => rmSync(home, { recursive: true, force: true }));

/** Подставные процессы: список отвечает по очереди, последний ответ — навсегда. */
function fake(lists: Array<number[] | Error>): Processes & { killed: number[] } {
  const killed: number[] = [];
  return {
    killed,
    list: () => {
      const next = lists.length > 1 ? (lists.shift() ?? []) : (lists[0] ?? []);
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    kill: (pid) => {
      killed.push(pid);
    },
  };
}

describe('аргументы временной копии (UD-68)', () => {
  it('обычный запуск — null: без обоих ключей это не замена', () => {
    expect(replaceArgs([exec], exec, home)).toBeNull();
    expect(replaceArgs([exec, '--replace', install], exec, home)).toBeNull();
    expect(replaceArgs([exec, '--replace', '--launcher', 'l.exe'], exec, home)).toBeNull();
  });

  it('из своей папки во временном каталоге: папка установки, файл-лаунчер и остальные параметры', () => {
    // ожидание — тот же resolve, что в коде: на Linux и macOS путь Windows-диска не абсолютный (найдено на Linux, UD-73)
    expect(
      replaceArgs([exec, '--board', 'x', '--replace', install, '--launcher', 'e:\\dl\\viboard.exe'], exec, home),
    ).toEqual({
      args: { install, launcher: resolve('e:\\dl\\viboard.exe'), payload, args: ['--board', 'x'] },
    });
  });

  it('не из временной папки или поверх установки — invalid: обычной программой не прикинется', () => {
    const invalid = { invalid: expect.any(String) };
    const installed = join(install, 'viboard-desktop.exe');
    expect(replaceArgs([exec, '--replace', install, '--launcher', 'l'], installed, home)).toEqual(invalid);
    expect(replaceArgs([exec, '--replace', payload, '--launcher', 'l'], exec, home)).toEqual(invalid);
    // папка установки внутри временной: убирая за собой, снесла бы её
    expect(replaceArgs([exec, '--replace', join(payload, 'in'), '--launcher', 'l'], exec, home)).toEqual(invalid);
  });
});

describe('закрыть программу, работающую из папки (UD-68)', () => {
  it('ничего не работает — закрыто, никого не трогали', async () => {
    const procs = fake([[]]);
    expect(await closeInstalled(install, procs)).toEqual({ ok: true, left: [] });
    expect(procs.killed).toEqual([]);
  });

  it('завершает процессы и убеждается, что ушли: кто остался — тем же и занимаются, пока список не опустеет', async () => {
    const procs = fake([[11, 12], [12], []]);
    expect(await closeInstalled(install, procs)).toEqual({ ok: true, left: [] });
    expect(procs.killed).toEqual([11, 12, 12]);
  });

  it('не ушла — честно говорит, какие процессы остались', async () => {
    const procs = fake([[7]]);
    expect(await closeInstalled(install, procs, 100)).toEqual({ ok: false, left: [7] });
    expect(procs.killed.length).toBeGreaterThan(1);
  });

  it('система не дала список — неудача с причиной, без попыток завершать', async () => {
    const procs = fake([new Error('PowerShell is gone')]);
    expect(await closeInstalled(install, procs)).toEqual({ ok: false, left: [], detail: 'PowerShell is gone' });
    expect(procs.killed).toEqual([]);
  });

  it('свой процесс не трогает, что бы ни сказал список', async () => {
    const procs = fake([[process.pid], []]);
    expect(await closeInstalled(install, procs)).toEqual({ ok: true, left: [] });
    expect(procs.killed).toEqual([]);
  });

  it('файл свободен, когда его нет и когда он никем не занят', () => {
    expect(fileFree(join(install, 'viboard-desktop.exe'))).toBe(true);
    mkdirSync(install, { recursive: true });
    const exe = join(install, 'viboard-desktop.exe');
    writeFileSync(exe, 'program');
    expect(fileFree(exe)).toBe(true);
  });
});

describe.runIf(process.platform === 'win32')('по-настоящему: процесс работает из папки (UD-68)', () => {
  it('находит его по пути, завершает и дожидается, пока файл программы освободится', async () => {
    const dir = join(home, 'live');
    mkdirSync(dir, { recursive: true });
    // настоящий процесс с именем файла оболочки, из папки установки: узел под чужим именем
    const exe = join(dir, 'viboard-desktop.exe');
    copyFileSync(process.execPath, exe);
    const child: ChildProcess = spawn(exe, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    try {
      const procs = windowsProcesses();
      const pid = child.pid ?? -1;
      // в списке системы процесс появляется не сразу
      for (let i = 0; i < 50 && !(await procs.list(dir)).includes(pid); i++) await sleep(200);
      expect(await procs.list(dir)).toEqual([pid]);
      expect(fileFree(exe)).toBe(false);

      expect(await closeInstalled(dir, procs)).toEqual({ ok: true, left: [] });

      expect(fileFree(exe)).toBe(true);
      expect(child.exitCode).not.toBeNull();
      expect(await procs.list(dir)).toEqual([]);
    } finally {
      child.kill();
      await sleep(300);
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* файл ещё отпускать не хочет — папка во временной, уберётся системой */
      }
    }
  }, 120_000);
});

describe('замена (UD-68)', () => {
  const args: ReplaceArgs = {
    install,
    launcher: join(home, 'viboard-desktop 9.9.9.exe'),
    payload,
    args: ['--board', 'x'],
  };

  function deps(over: Partial<ReplaceDeps> = {}): { calls: { run: unknown[][]; done: number }; deps: ReplaceDeps } {
    const calls = { run: [] as unknown[][], done: 0 };
    return {
      calls,
      deps: {
        procs: fake([[]]),
        waitMs: 100,
        run: (...run) => {
          calls.run.push(run);
          return Promise.resolve();
        },
        sameFile: () => true,
        done: () => {
          calls.done += 1;
        },
        ...over,
      },
    };
  }

  it('закрыла, запустила файл-лаунчер с прежними параметрами, увидела на месте новую программу — и вышла', async () => {
    const { calls, deps: d } = deps();
    const control = createReplace(args, d);
    expect(control.info()).toEqual({ launcher: args.launcher });
    expect(await control.replace()).toEqual({ ok: true });
    // второй запрос — тот же результат, второй замены нет
    expect(await control.replace()).toEqual({ ok: true });
    expect(calls.run).toEqual([[args.launcher, ['--board', 'x']]]);
    expect(calls.done).toBe(1);
  });

  it('программа не закрылась — лаунчер не запускается; «Повторить» пробует заново и после неудачи работает', async () => {
    let working = [5];
    const procs: Processes = { list: () => Promise.resolve(working), kill: () => undefined };
    const { calls, deps: d } = deps({ procs });
    const control = createReplace(args, d);
    expect(await control.replace()).toEqual({ ok: false, reason: 'processes', pids: [5] });
    expect(calls.run).toEqual([]);
    working = [];
    expect(await control.replace()).toEqual({ ok: true });
  });

  it('не узнала, работает ли — check; лаунчер не запустился — start с причиной; программа осталась прежней — unchanged', async () => {
    const blind = deps({ procs: fake([new Error('PowerShell is gone')]) });
    expect(await createReplace(args, blind.deps).replace()).toEqual({
      ok: false,
      reason: 'check',
      detail: 'PowerShell is gone',
    });
    const noStart = deps({
      run: () => Promise.reject(new Error('ENOENT')),
    });
    expect(await createReplace(args, noStart.deps).replace()).toEqual({
      ok: false,
      reason: 'start',
      detail: 'ENOENT',
    });
    const stale = deps({ sameFile: () => false });
    expect(await createReplace(args, stale.deps).replace()).toEqual({ ok: false, reason: 'unchanged' });
    expect(stale.calls.done).toBe(0);
  });

  it('два запроса подряд — одна попытка', () => {
    const { calls, deps: d } = deps({
      procs: { list: () => new Promise<number[]>(() => {}), kill: () => undefined },
    });
    const control = createReplace(args, d);
    const first = control.replace();
    expect(control.replace()).toBe(first);
    expect(calls.run).toEqual([]);
  });
});

describe('настоящая система', () => {
  it('программа та же — когда совпадают размер и время файла', () => {
    const { sameFile } = systemDeps();
    const a = join(home, 'a.exe');
    const b = join(home, 'b.exe');
    writeFileSync(a, 'program');
    writeFileSync(b, 'program');
    const at = new Date('2026-12-01T10:00:00Z');
    utimesSync(a, at, at);
    utimesSync(b, at, at);
    expect(sameFile(a, b)).toBe(true);
    writeFileSync(b, 'another program');
    utimesSync(b, at, at);
    expect(sameFile(a, b)).toBe(false);
    expect(sameFile(a, join(home, 'missing.exe'))).toBe(false);
  });

  it('скрипт уборки ждёт выхода, пробует до полминуты и удаляет только свою папку — кавычка в пути не ломает', () => {
    const script = removalScript(join(home, "a'b"));
    expect(script).toContain("Test-Path -LiteralPath '");
    expect(script).toContain('$i -lt 60');
    expect(script).toContain("Start-Sleep -Milliseconds 500; Remove-Item -LiteralPath '");
    expect(script).toContain("a''b' -Recurse -Force");
  });

  // найдено вживую: отделяющийся PowerShell без консоли молча выходил, и папка оставалась
  it.runIf(process.platform === 'win32')(
    'уборка после выхода по-настоящему: отделяющийся процесс удаляет папку',
    async () => {
      const dir = join(home, 'gone');
      mkdirSync(dir);
      writeFileSync(join(dir, 'program.exe'), 'x');
      removePayload(dir);
      for (let i = 0; i < 80 && existsSync(dir); i++) await sleep(250);
      expect(existsSync(dir)).toBe(false);
    },
    30_000,
  );
});
