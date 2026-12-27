// UD-73: каталог проекта — свойство устройства, а не доски. Доска ездит между машинами через git, а путь одной
// машины другой не годится: файл устройства projects.local.yml (в gitignore доски) побеждает над projects.yml.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { parseArgs } from '../../src/cli/args.js';
import { instant } from '../../src/cli/main.js';
import { cmdProject } from '../../src/cli/project.js';
import { readDeviceProjects, readLocalPaths, readProjects } from '../../src/core/board.js';
import { Fail } from '../../src/core/errors.js';
import { DEVICE_ONLY_FILES, LOCAL_PROJECTS_FILE } from '../../src/core/names.js';
import { addProject, setProjectPath, unsetProjectPath } from '../../src/core/ops.js';
import { PROTOCOL_DIR, toPosix } from '../../src/core/paths.js';
import { ensureDeviceFilesIgnored } from '../../src/core/sync.js';
import { initBoard } from '../../src/core/setup.js';
import { buildState } from '../../src/server/api.js';

const sh = promisify(execFile);
const root = mkdtempSync(join(tmpdir(), 'viboard-paths-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Первая машина — с Windows; вторая (эта) держит проект в другом месте. */
const FIRST = 'E:\\proj\\site';
const here = resolve(root, 'site');

async function board(name: string, noGit = true): Promise<string> {
  const path = join(root, name);
  await initBoard({
    board: path,
    project: { name: 'Сайт', path: FIRST },
    protocolDir: PROTOCOL_DIR,
    version: '0.1.0-test',
    noGit,
  });
  return path;
}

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

describe('каталоги проектов на устройстве (UD-73)', () => {
  it('без файла устройства — путь доски; файл устройства меняет путь только глазами этого устройства', async () => {
    const b = await board('plain');
    expect(readDeviceProjects(b)).toEqual([{ id: 'sayt', name: 'Сайт', path: FIRST }]);
    writeFileSync(join(b, LOCAL_PROJECTS_FILE), `sayt:\n  path: ${JSON.stringify(here)}\n`);
    expect(readLocalPaths(b)).toEqual(new Map([['sayt', here]]));
    expect(readDeviceProjects(b)).toEqual([{ id: 'sayt', name: 'Сайт', path: here }]);
    // общий файл не тронут: его перечитывает и перезаписывает addProject
    expect(readProjects(b)).toEqual([{ id: 'sayt', name: 'Сайт', path: FIRST }]);
    expect(readFileSync(join(b, 'projects.yml'), 'utf8')).toContain(JSON.stringify(FIRST));
  });

  it('set: путь устройства побеждает, проект без записи работает по доске; чужой id и пустой путь — ошибки', async () => {
    const b = await board('set');
    addProject(b, { name: 'Второй', path: '' });
    expect(setProjectPath(b, 'sayt', here)).toEqual({ id: 'sayt', name: 'Сайт', path: here });
    const text = readFileSync(join(b, LOCAL_PROJECTS_FILE), 'utf8');
    expect(text).toContain(`sayt:\n  path: ${JSON.stringify(here)}\n`);
    expect(text).not.toContain('E:'); // путь другой машины в файл устройства не попадает
    expect(readDeviceProjects(b)).toEqual([
      { id: 'sayt', name: 'Сайт', path: here },
      { id: 'vtoroy', name: 'Второй', path: '' },
    ]);
    expect(() => setProjectPath(b, 'netu', here)).toThrow(/project «netu» is not in projects\.yml/);
    expect(() => setProjectPath(b, 'sayt', '  ')).toThrow(/the folder is required/);
    // относительный путь — абсолютный: доску открывают из разных каталогов
    expect(setProjectPath(b, 'vtoroy', 'second').path).toBe(resolve('second'));
  });

  it('addProject не уносит путь устройства в projects.yml', async () => {
    const b = await board('leak');
    setProjectPath(b, 'sayt', here);
    const second = join(root, 'second');
    addProject(b, { name: 'Второй', path: second });
    const shared = readFileSync(join(b, 'projects.yml'), 'utf8');
    expect(shared).toContain(JSON.stringify(FIRST));
    expect(shared).not.toContain(JSON.stringify(here));
    expect(readProjects(b).map((p) => p.path)).toEqual([FIRST, second]);
    expect(readDeviceProjects(b).map((p) => p.path)).toEqual([here, second]);
  });

  it('unset: снова путь доски; последняя запись снята — файла устройства нет', async () => {
    const b = await board('unset');
    addProject(b, { name: 'Второй', path: '' });
    setProjectPath(b, 'sayt', here);
    setProjectPath(b, 'vtoroy', join(root, 'second'));
    expect(unsetProjectPath(b, 'sayt')).toEqual({ id: 'sayt', name: 'Сайт', path: FIRST });
    expect(readDeviceProjects(b).map((p) => p.path)).toEqual([FIRST, join(root, 'second')]);
    expect(existsSync(join(b, LOCAL_PROJECTS_FILE))).toBe(true);
    unsetProjectPath(b, 'vtoroy');
    expect(existsSync(join(b, LOCAL_PROJECTS_FILE))).toBe(false);
    expect(readDeviceProjects(b)).toEqual(readProjects(b));
    // записи не было — ничего не меняется, ошибки нет
    expect(unsetProjectPath(b, 'sayt').path).toBe(FIRST);
    expect(() => unsetProjectPath(b, 'netu')).toThrow(Fail);
  });

  it('.gitignore: новая доска получает строки файлов устройства; старая — недостающие строки, своё цело', async () => {
    const fresh = readFileSync(join(await board('fresh'), '.gitignore'), 'utf8').split('\n');
    for (const entry of DEVICE_ONLY_FILES) expect(fresh, entry).toContain(entry);

    // доска постарше: файл писался один раз при создании; CRLF с Windows и своя строка владельца
    const old = await board('old');
    writeFileSync(join(old, '.gitignore'), 'lock-*/\r\n.lock-*/\r\n# my notes\r\n');
    await board('old'); // повторный init — как --update-protocol
    const kept = `lock-*/\r\n.lock-*/\r\n# my notes\r\nsync.json\r\n${LOCAL_PROJECTS_FILE}\r\n`;
    expect(readFileSync(join(old, '.gitignore'), 'utf8')).toBe(kept);
    ensureDeviceFilesIgnored(old);
    expect(readFileSync(join(old, '.gitignore'), 'utf8')).toBe(kept);

    // файл без конца строки и без CRLF — недостающее дописывается с новой строки
    const unix = await board('unix');
    writeFileSync(join(unix, '.gitignore'), 'lock-*/');
    ensureDeviceFilesIgnored(unix);
    expect(readFileSync(join(unix, '.gitignore'), 'utf8')).toBe(
      `lock-*/\n.lock-*/\nsync.json\n${LOCAL_PROJECTS_FILE}\n`,
    );
  });

  it('файл устройства не попадает в git: синхронизация доски его не увезёт', async () => {
    const b = await board('git', false);
    setProjectPath(b, 'sayt', here);
    expect(existsSync(join(b, LOCAL_PROJECTS_FILE))).toBe(true);
    expect((await sh('git', ['status', '--porcelain', '--', LOCAL_PROJECTS_FILE], { cwd: b })).stdout).toBe('');
    await sh('git', ['check-ignore', '-q', LOCAL_PROJECTS_FILE], { cwd: b });
  }, 30_000);

  it('viboard project: список с пометкой, откуда путь; set и unset — по строке; неизвестное — справка', async () => {
    const b = await board('cli');
    addProject(b, { name: 'Второй', path: '' });
    const run = (...words: string[]): string[] =>
      output(() => cmdProject(parseArgs(['project', '--board', b, ...words])));
    // колонки — как в ls: id и имя добиты до самой длинной строки + 2
    expect(run()).toEqual([`sayt    Сайт    ${toPosix(FIRST)}  projects.yml`, 'vtoroy  Второй  -  projects.yml']);
    expect(run('set', 'sayt', here)).toEqual([`sayt  ${toPosix(here)}  this device — projects.local.yml, not in git`]);
    expect(run()).toEqual([`sayt    Сайт    ${toPosix(here)}  this device`, 'vtoroy  Второй  -  projects.yml']);
    expect(run('unset', 'sayt')).toEqual([`sayt  ${toPosix(FIRST)}  projects.yml`]);
    expect(() => run('move')).toThrow(/unknown «project move»/);
    expect(() => run('set', 'netu', here)).toThrow(/project «netu» is not in projects\.yml/);
    // без доски — отказ с подсказкой, как у остальных команд
    expect(() => cmdProject(parseArgs(['project', '--board', join(root, 'no-board')]))).toThrow(/board not found/);
  });

  it('API отдаёт каталоги этого устройства; протокол и справка называют файл устройства', async () => {
    const b = await board('api');
    setProjectPath(b, 'sayt', here);
    const state = await buildState({
      board: b,
      version: '0.1.0-test',
      promptContext: { board: b, cli: 'viboard' },
    });
    expect(state.projects).toEqual([{ id: 'sayt', name: 'Сайт', path: here }]);
    for (const file of ['AGENTS.md', 'security.md']) {
      expect(readFileSync(join(PROTOCOL_DIR, file), 'utf8'), file).toContain(LOCAL_PROJECTS_FILE);
    }
    const help = instant(parseArgs(['--help'])) ?? '';
    expect(help).toContain('viboard project set <id> <path>');
    expect(help).toContain('viboard project unset <id>');
  });
});
