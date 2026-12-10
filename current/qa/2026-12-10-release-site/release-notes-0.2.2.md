New
- Chat notifications in Telegram. New agent messages arrive in Telegram while viboard is running: pass the bot token once in Settings and turn the switch on. The token goes to the visendx command; viboard does not store it. Needs a visendx that knows setup --stdin and text --json.
- Autostart with the system. The desktop app opens when you sign in — on by default; the switch is in Settings.
- A screenshot from the clipboard. Press Ctrl+V in the card form: the screenshot shows as a preview and is attached to the card on Save.
- The activity feed. With the board open, the bottom-left corner says what is happening right now: an agent took a card, asked you, sent it to review; a card was moved or edited.
- Chat search. The field above the chat list finds a chat by the text of the whole conversation, by the chat title, by the card id and by the project.
- The archive. Closed cards and answered chats stop piling up: «Archive» in a card and in a chat thread, the «Archive» window in the header with a search and «Restore». For agents: viboard archive, viboard unarchive, viboard ls archive.
- The «Ignore» button in a chat thread: the question is no longer relevant — the card returns to the column todo, and the chat goes to the archive.

Fixed
- The installer exe kept opening the old version instead of updating: it compared versions with the third digit in the wrong place, and while viboard was running it skipped the update in silence. Now, over a running app, the new version offers «Close and update». If closing fails, the window says how to close it by hand and offers Retry and Skip.
- A phone in the same Wi-Fi network connects directly: the desktop installer asks once whether to add the Windows firewall rule.
- Closing the card window with something typed asks first: «Close without saving?».
- The switches in Settings return to their real state when the server refuses, and the reason stands right under the switch.
- With a long chat title the project chip shrank to «Vis…»; now the title gives way and the project name reads in full.
- Markdown in chats is rendered properly: bold text with inline code or a link inside, nested lists, tables.

Changed
- The viboard name in the header opens the project page: https://vishota.com/projects/viboard
- The «Board» window is now «Settings»; «Remote access» stays a separate window.
- One thread — one question: an agent asks the owner one question per chat thread.

Full list of changes: https://github.com/Vishota/viboard/blob/main/CHANGELOG.md
