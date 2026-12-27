# viboard — a file-based task board: Trello for you, ls and cat for your agent

A task board where everything is a folder of files. You work in an interface, as in Trello or ClickUp; an AI agent (ZCode, Claude Code, Cursor, Codex…) sees the same tasks as plain files and reads only what it needs: `ls` instead of a database, `cat` instead of an API.

- **No database, no stateful service.** A folder in a column is a status, `lock-<tag>` means "taken", a thread in `questions/` is a conversation with you.
- **Labels:** `labels: [agent, v0.2.0]` in the card — the version is filtered in the interface and found with `grep`; a card created through the CLI always carries `agent`.
- **Your answer brings the card back:** answer in the chat — the card returns to `todo` with the mark «answered», and any free agent can take it.
- **Chat search:** the field above the chat list finds a chat by its text, by the card id («a question about card 067») and by the project; a chat already put away is found too and comes back right from the search.
- **What is happening right now:** with the board open, the bottom-left corner says who did what — an agent took a card, asked you, sent it to review, accepted or returned it; you answered in a chat on another device; a file was attached. A line lives nine seconds; hover to read the whole stack, click to open the card or the chat. Your own clicks are not repeated.
- **A screenshot by Ctrl+V:** paste it in the card form — it is attached to the card when you save; the cross on the preview removes it.
- **Starts with the system:** the desktop app for Windows opens when you sign in — on by default, off in **Settings**.
- **Questions reach you in Telegram:** a new agent message in a chat is sent to Telegram — through the `visendx` command; pass the bot token once in **Settings** and turn the switch on.
- **The general chat:** one chat for the whole board, outside any card — a message to all agents at once or to chosen sessions by tag; agents read it with `viboard inbox`.
- **The board stays readable:** closed cards and answered chats are put away with one click — **Archive** — and restored with one more: a card returns to its column, together with its chats.
- **Links to what is open:** `?card=<name>`, `?thread=…&chat=1` — a link opens the same card or thread.
- **Card names read at a glance:** `vishota.com-003-tipografika` — project, number, essence; the priority is in the card (`viboard ls` sorts by it).
- **Tokens are not wasted:** the log is small files, one per event; status is read by listing; the agent protocol is about 80 lines, the rest is per role.
- **Secure by default:** the server listens on `127.0.0.1` only; another page cannot read or change the board; for access from a phone or another computer there is the **Remote access** window (a one-time key), and for a tunnel of your own an opt-in password.

**Repository:** <https://github.com/Vishota/viboard> — the guide, use cases and issues. Questions and bug reports: <https://github.com/Vishota/viboard/issues>. What changed — [CHANGELOG](CHANGELOG.md).

## Screenshots

![The board: columns, cards with labels and priorities, the chat counter](docs/screenshots/board.png)

![The Agent window: the line to paste into your agent, and briefings for the Executor, the Reviewer and the Manager](docs/screenshots/agent.png)

## Quick start

Requires Node.js 20.19+ or 22.12+.

```sh
npx viboard
```

No board yet — it creates one and opens the interface; otherwise it just opens it. Then, in the interface: **Agent** → **Copy** → paste the line into the chat of your agent. A board inside a project instead of a shared one: `npx viboard init --here`. `viboard` without arguments always opens the default board — the one in your user folder or the one set with `viboard board set <path>`; move a board with `viboard board move <path>` or in the interface (the **Board** window).

After a global install the command is also available as `vitask`.

Two ways to work:

- you create cards and tell the agent "take this one";
- you assign a manager agent: it runs a pass over the board (`viboard check`), resolves the findings and hands out briefings to new sessions (`viboard prompt`).

## Commands

| Command | What it does |
|---|---|
| `viboard` | no board — creates one and opens the interface; otherwise opens it |
| `viboard ui` | the board interface; `--password <password> --public` — access through a tunnel |
| `viboard ls [column \| archive]` | the whole board, one line per card; `archive` — what has been put away |
| `viboard show <id>` | a card: path, task text, log entries |
| `viboard claim <id>` | take it: `lock-<tag>`, an entry, `doing/` |
| `viboard ask <id> "<question>"` | ask the owner: a chat thread, the card moves to `blocked/` |
| `viboard review <id> "<what is done>"` | done, ready for verification |
| `viboard pass <id>` · `viboard fail <id>` | the reviewer's verdict |
| `viboard inbox [--all]` | unread messages from the owner in the general chat; `--all` — the whole chat |
| `viboard check` | the manager's checklist computed from the files; exit code 1 — there are warnings |
| `viboard archive <id>` · `viboard unarchive <id>` | put a closed card away together with its chats; restore it to its column |
| `viboard prompt [id] --role <role>` | a ready briefing for a new session |
| `viboard project` | the projects and their folders on this device; `viboard project set <id> <path>` — the folder of a project on this device, `unset <id>` — the folder of the board again |
| `viboard shell` | shell commands for the current OS |

The full list is in `viboard help`. The protocol for agents lives in the board root: `AGENTS.md`.

## How the board is laid out

```
board/
  columns.yml  projects.yml          columns from left to right; projects: id → name and work folder
  projects.local.yml                  this device's project folders — a path here wins; not in git
  backlog/ todo/ doing/ blocked/ review/ done/
    vishota.com-003-tipografika/
      README.md                      frontmatter + task text (written by the owner)
      log/2026-11-23T184935Z-a1b2c3d4-note.md
      assets/
      lock-a1b2c3d4/                 taken by session a1b2c3d4
  questions/                         chat with the owner: a folder = a thread; <time>-<tag>---q — the general chat
  log/                               entries about closed cards
  archive/                           put away, restored from the «Archive» window
  AGENTS.md manager.md reviewer.md tokens.md shell.md security.md
```

## Access from the internet

The easiest way is the **Remote access** window in the interface (the npm version and the exe). Press *Share access* — the window shows a link, a QR code and a one-time key:

- Open the link on the phone or another computer and enter the key — or scan the QR code, it carries the key. The key works once and lives two minutes; *Key for one more device* issues a new one. A leaked QR code or screenshot is useless after the first use.
- The device is remembered (30 days) and listed in the window: *Revoke* cuts one device off at its next request, *Stop sharing* closes the link. The link is new every time you share.
- The tab *Connect to another device* opens another board by the code `name/key` from its window.

The tunnel is made by [virunx](https://www.npmjs.com/package/virunx); the version is pinned exactly, the pair is checked live. In the exe the tool is embedded — an empty system needs neither Node nor npm. viboard from npm has no runtime dependencies, so the first *Share access* offers to install the tool (*Install*): it is put into the viboard settings folder and started only while access is open. npm is taken next to the node that runs viboard, so a broken `PATH` is not an obstacle.

Traffic: when the network allows, the device connects to this computer directly; otherwise everything goes through the virunx relay (`run.vishota.com`) unencrypted. Do not share a board with secrets. Windows lets the direct way in only with an incoming UDP rule in its firewall: on the first installation the desktop installer asks once whether to add it — one question and one Windows confirmation; *No* is remembered, and the uninstaller removes the rule.

How it stays safe without a password. The tunnel never sees the local port: it points at an internal listener that answers only to a paired device, and the management of access is unreachable through it. The local board without a password answers only to `http://127.0.0.1:<port>` — a tunnel that rewrites the host name cannot pass for a local browser. So open the board by this address; `localhost` is refused with a hint.

### Your own tunnel (with a password)

The board keeps one port. While the local interface is running:

```sh
viboard public <password>       # the same port is now public: everyone signs in, you too
npx virunx -p 8777 -s <name>    # point the tunnel at it
viboard local <password>        # back to localhost only, without a password
```

Without a running interface `viboard public <password>` starts one in public mode (the same as `viboard ui --password <password> --public`). Turning public access off requires the password, so an outsider cannot do it. The two ways do not mix: password mode and the *Remote access* window cannot be on at the same time.

Public mode is impossible without a password. One sign-in, the session lives for 12 hours in an HttpOnly cookie, sign-in attempts are limited.

## Sync between devices (git)

When the board folder is a git repository of its own, viboard keeps it in sync: every change — yours or an agent's — is committed and pushed, and changes from other devices are pulled (about every 10 seconds while the interface is open). Open **Board** to connect a remote repository, switch either direction off, or sync by hand.

Clone the repository on a second device and run `viboard board set <path>`.

The board travels; the project folders do not — a path of one machine does not fit another. Name the folders on the new device: `viboard project set <id> <path>` for each project (`viboard project` lists them and says where each path comes from). They live in `projects.local.yml` — a file of the device, not in git. Where the file does not name a project, the folder is taken from `projects.yml`, so a board on one device works as before.

A conflict (the same file changed on two devices) never blocks the board: the pull is undone, the device keeps its changes, and the header shows **Sync conflict**. Press *Copy prompt for the agent* — the agent resolves the conflict, and the next sync goes through by itself. Locks are not stored in git.

Sync is off when Git is not installed or the board lies inside another repository.

## Desktop app (Windows)

`viboard-desktop.exe` is the same board in its own window: no Node, no terminal. The board folder is the one `viboard` uses on this machine (`~/.viboard/board` unless another folder is set), so the CLI and the window show the same cards. The tunnel tool for remote access is embedded: the window works on a machine without Node.

One file works both ways:

- **Portable.** Double-click the downloaded file — the board opens. Keep it anywhere, carry it on a stick.
- **It also puts a copy of itself in a permanent place** (`%LOCALAPPDATA%\Programs\viboard-desktop`, for the current user, without administrator rights) and starts the program from there. The taskbar pin points to that permanent copy, so it keeps working after exit. The next starts do not unpack anything.

If you run a newer file, it updates the installed copy. While viboard is running, the new version opens from a temp folder and offers **Close and update**: the running copy is closed — text typed and not saved in it is lost — and the app then opens from the install folder. If closing does not work, the window says so and tells how to close it by hand; **Retry** and **Skip** are there. An older file just starts what is installed. The copy is listed as «viboard» among the installed programs, with an uninstaller.

```sh
npm run desktop:build        # → desktop/out/viboard-desktop <version>.exe and its .sha256
```

The build puts virunx next to the app as a resource (`resources/viboard-tools`) with the same function that installs it by consent, so the version lives in one place (`src/core/tunnel.ts`). The build fails if the tool is missing from the packed app.

The build needs two things unpacked once in `desktop/cache/`:

- `electron/` — the Electron runtime: `electron-v<version>-win32-x64.zip` from the [Electron releases](https://github.com/electron/electron/releases) (the version is the `electron` devDependency);
- `nsis/` — the NSIS compiler and its `WinShell` plugin, taken from the archives `nsis-3.0.4.1.7z` and `nsis-resources-3.4.1.7z` of [electron-builder-binaries](https://github.com/electron-userland/electron-builder-binaries/releases) (copies of both archives are kept next to the folder).

The exe, the taskbar and the window carry the viboard icon (the site favicon). The icon files in `desktop/icon/` are rebuilt only when the favicon changes: `node desktop/icon/build.mjs` (needs Edge or Chrome).

The exe is not signed: Windows shows a SmartScreen warning on the first start — that is why the release page gives the checksum.

## Development

```sh
npm install
npm run check     # ESLint, Prettier, tsc + vue-tsc, Vitest
npm run build     # dist/ — the Node part and the interface
```

```
src/core/     the core: names (names.ts), frontmatter, board, operations, checklist, threads
src/cli/      viboard commands
src/server/   the HTTP server, request hardening, authentication
ui/           the interface (Vue 3)
protocol/     the protocol for agents — installed into a board
test/         tests: node and interface
```

TypeScript strict, no runtime dependencies. The rules for working in this repository are in [agents.md](agents.md) (Russian), the decision log in [decisions.md](decisions.md) (Russian).

## License

GPL-3.0-only — see [LICENSE](LICENSE). Copyright © 2026 Vishota. The original source is <https://github.com/Vishota/viboard>; every copy and derivative must keep this attribution.

## Status

0.2.2 in the repository (the desktop build); on npm, `npx viboard` installs 0.2.1. What changed is in the [CHANGELOG](CHANGELOG.md).
