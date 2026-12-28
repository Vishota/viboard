# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Card numbers refer to the project board.

## [Unreleased]

### Added

- **The general chat** (231). One chat for the whole board, always the first row of the chat list: it is not tied to a card, so a message to all agents does not need a card of its own. It begins with your first message; *To:* picks the sessions it is for — by tag, or everyone. Agents do not write there: they read it with `viboard inbox`, which prints what is new for this session and remembers where it stopped; the next run prints only what came after. `viboard ls` says how many messages are unread, and the prompts for agents tell them to look. A message to other sessions is not printed on the first read — only a count, so a session does not pay for what is not for it; the whole chat is `viboard inbox --all`.
- **A new card opens at once** (278). After *Create*, the window of the new card replaces the form — no need to look for the card on the board. The page address carries the card, so a link opens the same.

### Changed

- **Text fields take all the height they can; the manual resize corner is gone** (279). The card window — new and edit — is as tall as the screen, and the description takes what is left. The chat field grows with the text up to the height of the chat panel and keeps a small strip for messages. Found live: without that strip a long message pushed *Send* out of the panel.

### Fixed

- **A message could leave without its addressee** (231, found live). The chat field and *To:* were cleared only after the server's answer; while one message was being saved, the next addressee could already be chosen — and the late clearing wiped it. Now they are taken at the moment of sending and the field is free at once; if the message does not go, the text and the addressees come back, and what was typed meanwhile stays.
- **The chat list said «No messages»** under the pinned general chat while that chat had messages (231, found live). Now it says «No other chats».
- **`viboard card add` help** showed the description as optional; the board does not create a card without it. The help says it is required.
- **A hint about a new session tag was printed twice** when a command that needs the tag ran without it.
- **`viboard check` warned about a done card whose id begins with digits** (found on the vishota.com board). A board log entry like `2026-12-25T200759Z-cd3fb385-286-280-posle-reliza-…-done.md` was read with the tag `cd3fb385-286` and the card `280-…`: the check asked to return to review a card that lies in `done/` with a valid pass, and the feed lost the card title. The ids of the cards on the board resolve «tag or id»; other entry names are read as before.

## [0.2.3] — 2026-12-28

### Fixed

- **A project folder belongs to a device, not to the board** (UD-73). `projects.yml` travels with the board through git, but the folder of a project is written differently on every machine: a board made on Windows sent every agent on a Linux machine to `E:\proj\…`. Now each device keeps its own folders in `projects.local.yml` — the same form, not in git — and a path there wins. `viboard project set <id> <path>` names the folder on this device, `viboard project unset <id>` returns the folder of the board, `viboard project` lists the projects with the folder of this device. Where the file does not name a project, the folder is taken from `projects.yml`, so a board on one device works as before. The protocol says where to look.
- **The `.gitignore` of an existing board gets the lines of the device's files** (UD-73, found on the way). It was written once, at creation, so a board older than git sync never received the `sync.json` line — and the settings of a device went to the repository. The missing lines are added at `viboard init` and before a device file is written; what the owner wrote there stays as it is.
- **The test suite failed on Linux**: a test expected a Windows path to stay as it is on every OS. On macOS the same test falls for another reason — the temp folder of the runner and its real path do not match; not touched here.

## [0.2.2] — 2026-12-10

### Added

- **Chat notifications in Telegram** (186). New agent messages — in card chats and in the general chat — arrive in Telegram while a viboard server is running. They go through the `visendx` command, so one bot and one chat serve everything. In **Settings**: pass the bot token once — it goes to visendx and viboard does not store it — and turn the switch on; a test line is sent at once. What was written before the switch was turned on is not sent, and your own answers are not sent either. A message that did not go out is retried, and the window says why. A paired phone cannot switch it or pass the token. Needs a visendx that knows `setup --stdin` and `text --json`.
- **Autostart with the system** (181). The desktop app opens when you sign in — on by default, from the first start of the new version; the switch is in **Settings**. The choice is remembered in `config.json`; a paired phone cannot switch it.
- **A screenshot from the clipboard** (187). In the card form — a new card or an edit — press Ctrl+V: the screenshot shows as a preview and is attached to the card on **Save**; the cross on the preview removes it. Text is pasted as usual. Two screenshots in one second get different names.
- **The activity feed** (060). With the board open, the bottom-left corner says what is happening right now: an agent took a card, asked you, sent it to review, accepted or returned it; you answered in a chat from another device; a file was attached; a card was moved, edited or put away. A line lives nine seconds; hovering over the feed expands the stack and holds the time; a click opens the card or the chat. Your own clicks are not announced — the result is already on the screen. More than six changes between two polls (a tab woken up after a while) become one line: «N changes on the board». Nothing is stored: each poll compares the previous board with the new one.
- **Chat search** (174). The field above the chat list finds a chat by the text of the whole conversation, by the chat title, by the card id («a question about card 067») and by the project. A chat that has already been put away is found too — by its first line, the card id and the project — and comes back right from the search; nothing found is said in a word.
- **The archive** (168). Closed cards and answered chats stop piling up: **Archive** in a card and in a chat thread, and the **Archive** window in the header — one list of what has been put away, with a search and **Restore**. A card is put away together with its chats and returns to the column it came from. For agents: `viboard archive <id>`, `viboard unarchive <id>`, `viboard ls archive`; `viboard show` and `viboard find` read an archived card as well. A card in progress and a chat waiting for the owner are not archived. The archive is the owner's: an agent archives a card only when the owner or its assignment says so — the protocol and `viboard help` say it, and `viboard check` does not suggest archiving.
- **The «Ignore» button in a chat thread** (170). It sends the owner's message to the thread: the question is no longer relevant, do not wait for an answer. The thread stops waiting for the owner, the card returns to `todo/` like after any answer, and the chat goes to the archive (168).

### Fixed

- **An update over a running app** (UD-68). The installer exe kept opening the old version instead of updating, for two reasons. It compared versions with the third digit in the wrong place, so an installed 0.2.1 looked newer than the 0.2.2 file; and while viboard was running it skipped the update in silence. Now the new version opens from a temp folder and offers **Close and update**: the running copy is closed and checked to be gone, the same file installs, and the app opens from the install folder. When closing fails, the window says so, tells how to close it by hand and offers **Retry** and **Skip**. Closing is forced — text typed and not saved in the old window is lost; the offer says so.
- **A phone in the same Wi-Fi network connects directly** (202). Without an incoming UDP rule Windows dropped the direct connection, and the phone went through the relay. The desktop installer now asks once whether to add the rule — one question and one Windows confirmation; *No* is remembered, the uninstaller removes the rule. The tunnel tool is pinned to virunx 0.5.1, which resolves local addresses: the new exe carries it, and viboard from npm offers to install it at the next *Share access*.
- **Closing the card window asks first** (190). Creating or editing a card with something typed: the cross, a click on the dimmed background, Esc and «Cancel» now ask «Close without saving?» instead of throwing the text away. An empty form and an untouched card close as before. «Cancel» in the question — or Esc, or its cross — keeps everything.
- **The switches in Settings** (186). When the server refused to turn Telegram on, the switch stayed on, and the reason appeared at the bottom of the window, far from the switch. Now the switch returns to its real state and the reason stands right under it — under the token form for the token. The autostart switch had the same flaw. An error that is over on the server now leaves the open window by itself.
- **The project chip in the chat list** (175, found by the owner live). With a long chat title the chip shrank together with the title — to «Vis…» — and the project could not be told. Now the title gives way and the project name reads in full.
- **Markdown in chats** (171). What agents write is rendered properly: bold text with inline code or a link inside (17 of 74 real messages on a board showed raw asterisks), lines indented under a list item, nested lists, code indented by four spaces, table separators with alignment. A line that continues an option stays in the option button instead of disappearing. The protocol now says: write valid Markdown.

### Changed

- **The viboard name opens the project page** (UD-69). The name in the header — and on the sign-in screen, where it was plain text — leads to `https://vishota.com/projects/viboard` instead of the repository; the repository link stays in the help window.
- **The «Board» window is now «Settings»** (181). The board folder, the default board, the move to another folder and the sync are there, together with the autostart switch. **Remote access** stays a separate window.
- **One thread — one question** (169). An agent asks the owner one question per thread: the owner picks one option per thread, so several questions in one thread could not be answered one at a time. A second question is a second `ask`. The rule is in the protocol, in `viboard help` and in the briefing for a new session.

## [0.2.1] — 2026-11-30

### Added

- **Remote access without a password**: the **Remote access** window in any version. *Share access* gives a link, a QR code and a one-time key (two minutes, one device); the device is remembered, listed and can be revoked. *Connect to another device* opens another board by the code `name/key`. The tunnel tool (virunx, the version is pinned exactly) is embedded in the exe; from npm it is installed by consent — npm is taken next to node, so a broken `PATH` is not an obstacle. Without a password the local board answers only to `http://127.0.0.1:<port>`: a tunnel can no longer pass for a local browser.

### Fixed

- Found live while checking remote access: the first-visit help covered the key field on a device that is not paired yet; a revoked device kept the board on screen until a reload; the internal listener could fall into a port range reserved by the system; the install by consent failed without npm in `PATH` and the window showed «internal server error» instead of the reason.
- The exe left without the embedded tunnel tool: electron-builder drops nested `node_modules` that are not a declared dependency. The build puts the tool into the app resources itself and fails if it is missing there.
- Found while checking the build: a test launcher could write into the real installation folder and the real registry. Test builds (`TEST_INSTDIR`) now install only into their own folder and do not touch the registry, the Start menu or launch the app.

## [0.2.0] — 2026-11-26

### Added

- **The owner's answer brings the card back** (057). When you answer in a thread, the card returns from `blocked/` to `todo/` by itself: the lock is removed and an `answer` entry is written in its log, so any free agent can take it. The card gets the mark «answered» — in the interface and in `viboard ls`.
- **Chat and card are linked** (057): the chat list shows the project of the card, «Open card» in a thread opens its card, «Chat» in the card window opens its thread.
- **Labels** (059): `labels: [agent, v0.2.0]` in the card's frontmatter, the known list in `labels.yml`. A card created through the CLI always carries `agent`. The interface filters by a label (a version in one click), `viboard ls --label v0.2.0` and `grep` find cards without opening them.
- **Remote access on the same port** (141): `viboard public <password>` makes the running interface public — everyone, including localhost, signs in; `viboard local <password>` returns to localhost without a password. No second port.
- **`viboard show <id>` prints the whole thread of the card** (140), every message in order, without `--log` — an agent reads the entire conversation.
- **Draft recovery** (154): what you type in the chat is saved as you type and survives a reload; the field opens empty and an inconspicuous link «Restore draft» brings the text back.
- **The card id is visible in the interface** (138) — on the card in the column and in the open card; a click copies it.
- **The mark «question for you»** on a card whose question is still unanswered — the accent marks where your word is needed; «answered» is neutral (057).

- **The viboard icon everywhere** (150): the exe file, the taskbar and the window carry the site favicon instead of the default Electron icon.

### Fixed

- **The Windows exe is one file that works as portable and as an installed program** (046). Before, the portable file unpacked itself into a temporary folder on every start — slow, and a taskbar pin pointed to that folder and did not open after exit. Now the first start also puts a copy in a permanent place and runs it from there: the pin keeps working, the next starts are instant. A newer file updates the installed copy; an older one starts what is installed.
- Option buttons in a chat thread showed raw markup («**A.** …»); now «A. …», and that text goes as the answer (057).
- One request to the mode endpoint without the control token could crash the server (141).

## [0.1.3] — 2026-11-25

### Changed

- All links lead to the public repository <https://github.com/Vishota/viboard> — in the interface, README and the package metadata (051).
- The desktop build writes `<name>.exe.sha256` next to the exe (046).

## [0.1.2] — 2026-11-25

### Added

- **Sync between devices through git** (049): when the board is a git repository of its own, changes are committed and pushed and pulled from other devices automatically while the interface is open. A conflict never blocks the board: the pull is undone and the window gives a prompt for an agent to resolve it.
- **`viboard-desktop.exe`** for Windows (046): the board in its own window, without Node. Portable, one file.
- **What is open is kept in the page address** (072): `?card=<name>`, `?thread=…&chat=1`, `?agent`, `?board`, `?help`, `?task` — a link opens the same.
- **Search and filters** (044): text, project, priority, «In progress», «Waiting for you».
- **Interface language Ru/En** and the help window with the first steps, shown once (048).
- **One default board for the device** (047): `viboard board`, `viboard board set`, `viboard board move`; the «Board» window.
- **Help for agents** in the CLI and the manager's regulation of the package protocol (045, 070): a question to the owner — only through a thread; the full manager regulation.

### Changed

- **The priority is no longer part of the card folder name** (050): `vishota.com-003-tipografika` instead of `vishota.com-P1-003-tipografika`. Changing the priority no longer renames the folder. `viboard check` points at old folders, `viboard fix` renames them.
- Columns stretch to the full height of the board, so a card can be dropped anywhere along the neighbouring column (058).

### Fixed

- A card did not open after its priority had been changed (050).
- `viboard unblock` and `viboard mv` ignored `$VIBOARD_SESSION` and wrote an agent's action as the owner's (071).
- After review: the filter bar without a board, a late search answer, frontmatter in search (044); path placeholders and `<html lang>` (048); a board move replacing the default and busy files (047).
