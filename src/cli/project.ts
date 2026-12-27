// `viboard project` — каталоги проектов на этом устройстве (UD-73): доска одна на все устройства, пути у каждого свои.
import { readDeviceProjects, readLocalPaths } from '../core/board.js';
import { Fail } from '../core/errors.js';
import { LOCAL_PROJECTS_FILE } from '../core/names.js';
import { setProjectPath, unsetProjectPath } from '../core/ops.js';
import { toPosix } from '../core/paths.js';
import type { Args } from './args.js';
import { need, requireBoard } from './context.js';
import { say } from './io.js';

const USAGE = 'viboard project · viboard project set <id> <path> · viboard project unset <id>';

const HERE = 'this device';
const BOARD = 'projects.yml';

const folder = (path: string): string => (path === '' ? '-' : toPosix(path));

export function cmdProject(args: Args): number {
  const sub = args.positional[1] ?? 'show';
  const board = requireBoard(args);
  if (sub === 'show') {
    const local = readLocalPaths(board);
    const projects = readDeviceProjects(board);
    const idWidth = Math.max(4, ...projects.map((p) => p.id.length)) + 2;
    const nameWidth = Math.min(26, Math.max(4, ...projects.map((p) => p.name.length))) + 2;
    for (const p of projects) {
      say(`${p.id.padEnd(idWidth)}${p.name.padEnd(nameWidth)}${folder(p.path)}  ${local.has(p.id) ? HERE : BOARD}`);
    }
    return 0;
  }
  if (sub === 'set') {
    const project = setProjectPath(
      board,
      need(args.positional[2], 'the project id'),
      need(args.positional[3], 'the folder on this device'),
    );
    say(`${project.id}  ${toPosix(project.path)}  ${HERE} — ${LOCAL_PROJECTS_FILE}, not in git`);
    return 0;
  }
  if (sub === 'unset') {
    const project = unsetProjectPath(board, need(args.positional[2], 'the project id'));
    say(`${project.id}  ${folder(project.path)}  ${BOARD}`);
    return 0;
  }
  throw new Fail(`unknown «project ${sub}»\n\n${USAGE}`);
}
