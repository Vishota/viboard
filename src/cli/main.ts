// viboard — точка входа CLI. Одна команда — один шаг протокола; вывод читается человеком и агентом.

import { isBoard } from '../core/board.js';
import { boardInfo } from '../core/home.js';
import { cmdBoard } from './board.js';
import { VERSION } from '../core/version.js';
import { option, parseArgs, type Args } from './args.js';
import {
  cmdAsk,
  cmdClaim,
  cmdFail,
  cmdFind,
  cmdInbox,
  cmdLs,
  cmdNote,
  cmdPass,
  cmdReview,
  cmdSession,
  cmdShow,
} from './agent.js';
import { Fail } from '../core/errors.js';
import {
  cmdArchive,
  cmdCardAdd,
  cmdCheck,
  cmdFix,
  cmdLog,
  cmdMv,
  cmdPrompt,
  cmdShell,
  cmdStamp,
  cmdUnarchive,
  cmdUnblock,
} from './manage.js';
import { cmdProject } from './project.js';
import { cmdAccess, cmdInit, cmdUi } from './setup.js';
import { say, sayError } from './io.js';

const USAGE = `viboard ${VERSION} — file-based task board: Trello for the owner, ls and cat for an agent

For an AI agent
  viboard is a task board that is just a folder of files: no database, no API. You read tasks
  with ls and cat and change them only through the commands below.
  1. viboard prompt — prints a ready briefing: the board folder and its rules file
  2. Read that file, <board>/AGENTS.md — about 80 lines, the whole rule set
  3. viboard ls → pick a free card → viboard session → viboard claim <id>
  4. viboard inbox → unread messages from the owner in the general chat: what to do next, or just a note
  Need the owner? viboard ask <id> "<question>" — a thread is the only channel, never a file in the card; one question — one thread.
  Done? viboard review <id> "<what was done>".

Start
  viboard                              the default board (the user folder, not the working directory): creates it if needed and opens the UI
  viboard init [--here | --board <path>] [--project <name>] [--update-protocol] [--no-git]
  viboard ui [--port 8777] [--no-open] [--password <password> [--public]]
  viboard public <password>              password on the same port: everyone signs in, you too (for a tunnel of your own)
  viboard local <password>               back to localhost only, without a password
      remote access without a password: the «Remote access» window in the UI — a QR code or a one-time key lets in
      a phone or another computer. Without a password the board opens at http://127.0.0.1:<port> only: other names are refused.

Agent   (board: --board <path> → $VIBOARD_BOARD → the default folder, see «Board folder»; tag: --session or $VIBOARD_SESSION)
  viboard session                          new session tag
  viboard ls [column | archive]            cards: P · id · project · lock · title
                                         and, above them, the unread messages from the owner in the general chat
  viboard inbox [--all]                    unread messages from the owner in the general chat — printed and marked read
                                         to you, to everyone or to other sessions: that is general conversation, it may not be for you
                                         --all: the whole chat as it is, nothing is marked
  viboard show <id> [--log]                card: path, README, log entries
  viboard find <id|fragment>               path to the card
  viboard claim <id> [--force]             take it: lock → entry → doing/
  viboard note <id> <text | --file F>      entry in the card log/
  viboard ask <id> <question | --file F>   ask the owner: thread + blocked/
                                         one question per thread, in Markdown: the owner picks one option in a thread
  viboard review <id> <text | --file F>    done, ready for review: entry + review/
  viboard pass <id> [text]                 verdict: done/ + entry in the board log/
  viboard fail <id> <finding | --file F>   verdict: back to doing/
  viboard archive <id>                     the card and its threads → archive/ (a free card only)
                                         an agent archives only when the owner says so — never on its own
  viboard unarchive <id>                   archive/ → back to the column it came from (no such column — todo/)

Manager
  viboard check                            the pass checklist; exit code 1 — there are warnings
  viboard fix                              card names ← frontmatter
  viboard mv <id> <column> [--force]       move (a locked card — only with --force)
  viboard unblock <id>                     blocked/ → doing/ (has a lock) or todo/
  viboard log [N]                          feed: decisions, questions, verdicts, done
  viboard prompt [id] [--role R]           briefing for a new session: executor | reviewer | manager

By hand
  viboard card add --project <id> --title "<title>" --body "<text>" | --body-file <file> [--priority 1-5] [--column C] [--label "a,b"]
                                         the card always gets the label agent; state it anyway: --label agent
  viboard stamp --session <tag> --card <id|-> --kind <type> [--dir <directory>]
  viboard shell                            shell commands for your OS

Board folder
  viboard board                            where the board is and which folder is the default
  viboard board set <path>                 make an existing board the default
  viboard board move <path> [--force]     move the board to another folder (refuses while agents hold locks)

Project folders
      the board is shared through git, the folders are not: a path of one machine does not fit another
  viboard project                         projects and their folders on this device
  viboard project set <id> <path>         the folder of the project on this device: projects.local.yml, not in git;
                                         it wins over projects.yml
  viboard project unset <id>              the folder of projects.yml again`;

type Handler = (args: Args) => number | Promise<number>;

const COMMANDS: Record<string, Handler> = {
  init: (args) => cmdInit(args, false),
  ui: (args) => cmdUi(args),
  public: (args) => cmdAccess(args, true),
  local: (args) => cmdAccess(args, false),
  board: cmdBoard,
  project: cmdProject,
  session: cmdSession,
  ls: cmdLs,
  inbox: cmdInbox,
  show: cmdShow,
  find: cmdFind,
  claim: cmdClaim,
  note: cmdNote,
  ask: cmdAsk,
  review: cmdReview,
  pass: cmdPass,
  fail: cmdFail,
  check: cmdCheck,
  fix: cmdFix,
  mv: cmdMv,
  unblock: cmdUnblock,
  archive: cmdArchive,
  unarchive: cmdUnarchive,
  log: cmdLog,
  prompt: cmdPrompt,
  shell: () => cmdShell(),
  stamp: cmdStamp,
  card: cmdCardAdd,
};

/** Запуск без команды: есть доска — UI; нет — init и сразу UI. */
async function runDefault(args: Args): Promise<number> {
  const board = boardInfo(option(args, 'board')).path;
  return isBoard(board) ? cmdUi(args, board) : cmdInit(args, true);
}

/** Ответ без доски и без команды: версия и справка — флагом (`--version`, `--help`) или словом (`-v`, `help`, `-h`). */
export function instant(args: Args): string | null {
  const first = args.positional[0];
  if (args.flags.version !== undefined || first === '-v') return VERSION;
  if (args.flags.help !== undefined || first === 'help' || first === '-h') return USAGE;
  return null;
}

export async function main(argv: readonly string[]): Promise<void> {
  const args = parseArgs(argv);
  const verb = args.positional[0];
  try {
    // до разбора команды: `viboard --help` не должен запускать интерфейс (баг найден при публикации)
    const answer = instant(args);
    if (answer !== null) return say(answer);
    if (verb === undefined) {
      process.exitCode = await runDefault(args);
      return;
    }
    const handler = COMMANDS[verb];
    if (!handler) throw new Fail(`unknown command «${verb}»\n\n${USAGE}`);
    process.exitCode = await handler(args);
  } catch (e) {
    process.exitCode = 1;
    sayError(e instanceof Error ? e.message : String(e));
    if (!(e instanceof Fail)) sayError(e instanceof Error ? (e.stack ?? '') : '');
  }
}
