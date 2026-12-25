// Локализация интерфейса (карточка 048): только представление, никогда данные.
// Ключ — сам английский текст: `t('New task')` отдаёт его на текущем языке. Имена колонок, карточек,
// полей файлов не переводятся: подпись в интерфейсе обязана равняться имени в файловой системе.
import { ref } from 'vue';

export type Locale = 'en' | 'ru';

const STORAGE = 'viboard.locale';

/** Английский текст → русский. Отсутствующий ключ остаётся английским. */
const ru: Record<string, string> = {
  Language: 'Язык',
  'How viboard works': 'Как устроен viboard',
  'viboard is a task board that is a regular folder on your disk. You work in this window; an AI agent works with the same tasks as files.':
    'viboard — это доска задач, которая лежит обычной папкой на диске. Вы работаете в этом окне, ИИ-агент — с теми же задачами как с файлами.',
  'Create a task': 'Создайте задачу',
  'Press «+ Task», fill in the title and the description.': 'Нажмите «+ Задача», заполните название и описание.',
  'Open «Agent», copy the first line and paste it into the chat of your agent.':
    'Откройте «Агент», скопируйте первую строку и вставьте её в чат своего агента.',
  'The agent picks the task up': 'Агент возьмёт задачу',
  'It moves the card itself: todo → doing → review → done. Its questions appear in «Chat».':
    'Он сам двигает карточку: todo → doing → review → done. Его вопросы появляются в «Чате».',
  'Hide the details': 'Свернуть',
  'Columns and files': 'Колонки и файлы',
  Columns: 'Колонки',
  'not ready to be taken': 'постановка не готова',
  'ready to be taken': 'можно брать',
  'someone is working on it': 'кто-то работает',
  'waits for your answer in «Chat»': 'ждёт вашего ответа в «Чате»',
  'done, waits for verification': 'сделано, ждёт проверки',
  closed: 'закрыта',
  'Where the files are': 'Где файлы',
  'Everything you see here is in this folder. Open it in any file manager — the cards are ordinary files:':
    'Всё, что вы видите здесь, лежит в этой папке. Откройте её в любом файловом менеджере — карточки это обычные файлы:',
  'Got it': 'Понятно',
  Help: 'Справка',
  '+ Task': '+ Задача',
  '+ column': '+ колонка',
  Agent: 'Агент',
  'All projects': 'Все проекты',
  'Attach file': 'Прикрепить файл',
  // вставка скриншота (карточка 187)
  'Paste a screenshot with Ctrl+V': 'Ctrl+V — вставить скриншот',
  'Screenshots are attached on save': 'Скриншоты вложатся при сохранении',
  '{n} screenshot(s) not attached': 'Скриншотов не вложено: {n}',
  Remove: 'Убрать',
  'Back to list': 'К списку',
  Board: 'Доска',
  // окно «Настройки» и автозапуск (карточка 181)
  Settings: 'Настройки',
  Autostart: 'Автозапуск',
  'Open viboard when I sign in to the system': 'Открывать viboard при входе в систему',
  'Available in the desktop app.': 'Доступно в приложении viboard.',
  // уведомления в Telegram через visendx (карточка 186)
  Telegram: 'Telegram',
  'Send new agent messages from the chats to Telegram': 'Слать новые сообщения агентов из чатов в Telegram',
  'Not sent: {error}': 'Не отправлено: {error}',
  'Not passed: {error}': 'Не передано: {error}',
  'Goes through the visendx command. viboard does not store the token: type it once — it is passed to visendx.':
    'Идёт через команду visendx. viboard не хранит токен: введите его один раз — он передаётся visendx.',
  'Bot token — write-only': 'Токен бота — только на запись',
  'Chat id (optional)': 'Chat id (необязательно)',
  'Pass to visendx': 'Передать visendx',
  'The token is passed to visendx.': 'Токен передан visendx.',
  'Passing the token to visendx…': 'Передаю токен visendx…',
  'Open Telegram and send /start to the bot — visendx is waiting for it (up to 2 minutes).':
    'Откройте Telegram и отправьте боту /start — visendx ждёт его (до 2 минут).',
  'Board moved to {path}': 'Доска перенесена в {path}',
  'Briefing copied': 'Текст задания скопирован',
  'Briefing for a new session': 'Задание для новой сессии',
  'Briefing text': 'Текст задания',
  Cancel: 'Отмена',
  'Git sync': 'Синхронизация с git',
  'The board lies inside another repository. Sync works only when the board folder is a repository of its own.':
    'Доска лежит внутри другого репозитория. Синхронизация работает, только когда папка доски — отдельный репозиторий.',
  'The board folder is not a git repository yet. Run git init in it to sync the board between devices.':
    'Папка доски ещё не git-репозиторий. Выполните в ней git init, чтобы синхронизировать доску между устройствами.',
  'Git is not installed. Install Git to sync this board between devices.':
    'Git не установлен. Установите Git, чтобы синхронизировать доску между устройствами.',
  'The board is a git repository: commit and push send your changes, pull brings the changes from another device.':
    'Доска — git-репозиторий: commit и push отправляют ваши изменения, pull приносит изменения с другого устройства.',
  Remote: 'Удалённый',
  'not connected': 'не подключён',
  Status: 'Состояние',
  'Sync is off': 'Выключена',
  'Up to date': 'Всё отправлено',
  'Not sent yet': 'Есть неотправленное',
  Conflict: 'Конфликт',
  'Sync failed': 'Ошибка синхронизации',
  Connect: 'Подключить',
  'Remote repository connected': 'Удалённый репозиторий подключён',
  'Pull automatically': 'Тянуть автоматически',
  'Commit and push automatically': 'Коммитить и отправлять автоматически',
  'Sync now': 'Синхронизировать',
  Synced: 'Синхронизировано',
  'Copy prompt for the agent': 'Скопировать промпт для агента',
  'Git sync needs your attention': 'Синхронизация с git требует внимания',
  'Sync conflict': 'Конфликт синхронизации',
  'Use this board as the default': 'Сделать эту доску доской по умолчанию',
  'The same files changed on two devices. Nothing is lost: this device keeps its changes; they are not sent until the conflict is resolved.':
    'Одни и те же файлы изменены на двух устройствах. Ничего не потеряно: это устройство сохраняет свои изменения; они не отправляются, пока конфликт не разрешён.',
  'The conflict is still there': 'Конфликт всё ещё есть',
  '{count} files are left in the old folder — close the program that holds them and delete {path}':
    'В старой папке осталось файлов: {count} — закройте программу, которая их держит, и удалите {path}',
  'The default board is unchanged: {path}': 'Доска по умолчанию не изменилась: {path}',
  'Guide, use cases and issues:': 'Гайд, юз кейсы и вопросы:',
  'Card id — click to copy': 'Id карточки — клик копирует',
  'Card id copied': 'Id карточки скопирован',
  Labels: 'Ярлыки',
  'All labels': 'Все ярлыки',
  'Add label': 'Добавить ярлык',
  'new label, for example v0.2.0': 'новый ярлык, например v0.2.0',
  'Open card': 'Открыть карточку',
  'Open the card of this thread': 'Открыть карточку этой ветки',
  'Restore draft': 'восстановить черновик',
  answered: 'есть ответ',
  'question for you': 'вопрос вам',
  'Remote access': 'Удалённый доступ',
  'Share access with another device': 'Дать доступ с другого устройства',
  'Connect to another device': 'Подключиться к другому устройству',
  'The tunnel tool for this viboard version is not installed yet: virunx {version}, a small package from npm. It is put into the viboard settings folder and started only when you share access.':
    'Инструмент туннеля для этой версии viboard ещё не установлен: virunx {version}, небольшой пакет из npm. Он кладётся в папку настроек viboard и запускается, только когда вы даёте доступ.',
  'Traffic: visitors connect to this computer directly when the network allows; otherwise everything goes through the virunx relay (run.vishota.com) in plain form. Do not share a board with secrets.':
    'Трафик: посетители подключаются к этому компьютеру напрямую, когда сеть позволяет; иначе всё идёт через relay virunx (run.vishota.com) в открытом виде. Не открывайте доску с секретами.',
  'Open the board from a phone or another computer: the link appears here, with a QR code and a one-time key.':
    'Откройте доску с телефона или другого компьютера: здесь появится ссылка, QR-код и одноразовый ключ.',
  Install: 'Установить',
  'Share access': 'Дать доступ',
  'Scan the QR code with the phone camera or enter the code. The key works once.':
    'Отсканируйте QR-код камерой телефона или введите код. Ключ работает один раз.',
  'The key expires in {seconds} s': 'Ключ истекает через {seconds} с',
  'The key has expired or is used — get a new one for the next device':
    'Ключ истёк или уже использован — получите новый для следующего устройства',
  'Key for one more device': 'Ключ ещё для одного устройства',
  'Copy link': 'Скопировать ссылку',
  'Stop sharing': 'Закрыть доступ',
  'Access is closed': 'Доступ закрыт',
  'Device disconnected': 'Устройство отключено',
  'Connected devices': 'Подключённые устройства',
  'No devices yet': 'Устройств пока нет',
  'last seen {when}': 'было {when}',
  Revoke: 'Отозвать',
  'Connect to the board': 'Подключиться к доске',
  'Scan the QR code on the screen of another device with the phone camera, or enter the code from it.':
    'Отсканируйте QR-код с экрана другого устройства камерой телефона или введите код с него.',
  'name/key or link': 'имя/ключ или ссылка',
  'Enter the code as «name/key» or paste the link': 'Введите код в виде «имя/ключ» или вставьте ссылку',
  'Saved devices': 'Сохранённые устройства',
  Forget: 'Забыть',
  'QR code with the link': 'QR-код со ссылкой',
  'Board of another device': 'Доска другого устройства',
  'Ask its owner for a key: «Remote access» → «Share access with another device». The key works once and for two minutes.':
    'Попросите у её владельца ключ: «Удалённый доступ» → «Дать доступ с другого устройства». Ключ работает один раз и две минуты.',
  'Too many attempts — wait a minute': 'Слишком много попыток — подождите минуту',
  'The key is wrong or already used': 'Ключ неверен или уже использован',
  'This board is opened from another computer: access to it is managed in the window «Remote access» on that one. Here you can connect to a different device.':
    'Эта доска открыта с другого компьютера: доступом к ней управляют в окне «Удалённый доступ» на нём. Здесь можно подключиться к другому устройству.',
  key: 'ключ',
  Ignore: 'Игнорировать',
  'Ignore the question: a message goes to the chat, the agent will not wait for an answer; the chat goes to the archive':
    'Игнорировать вопрос: в чат уйдёт сообщение, агент не будет ждать ответа, чат уйдёт в архив',
  Chat: 'Чат',
  'Clear filters': 'Сбросить фильтры',
  Close: 'Закрыть',
  'Column «{name}» is empty and will be deleted.': 'Колонка «{name}» пуста и будет удалена.',
  'Connect an agent': 'Подключить агента',
  Copied: 'Скопировано',
  Copy: 'Копировать',
  'Copy for agent': 'Скопировать для агента',
  // несохранённая карточка (карточка 190)
  'Close without saving?': 'Закрыть без сохранения?',
  'The card is not created. What you have typed and pasted here will be lost.':
    'Карточка не создана. Написанное и вставленное здесь пропадёт.',
  'The changes are not saved. The card stays as it was.': 'Изменения не сохранены. Карточка останется прежней.',
  Discard: 'Не сохранять',
  Create: 'Создать',
  Default: 'По умолчанию',
  'Delete card': 'Удалить карточку',
  'Delete column': 'Удалить колонку',
  Delete: 'Удалить',
  Description: 'Описание',
  Edit: 'Редактировать',
  'Enter the new folder': 'Укажите новую папку',
  Executor: 'Исполнитель',
  'File is larger than 20 MB': 'Файл больше 20 МБ',
  Folder: 'Папка',
  'In progress': 'В работе',
  'Left behind, open in another program: {file}': 'Остался на месте, файл открыт в другой программе: {file}',
  'Loading…': 'Загрузка…',
  Manager: 'Менеджер',
  Message: 'Сообщение',
  'Move anyway — working agents keep reading the old folder':
    'Перенести всё равно — работающие агенты продолжат читать старую папку',
  'Move the board': 'Перенести доску',
  'Move to another folder': 'Перенести в другую папку',
  Move: 'Перенести',
  Name: 'Название',
  'New column': 'Новая колонка',
  'New project': 'Новый проект',
  'New task': 'Новая задача',
  'No connection to the board server': 'Нет соединения с сервером доски',
  'No other chats': 'Других чатов нет',
  Password: 'Пароль',
  Priority: 'Приоритет',
  Project: 'Проект',
  'Project folder': 'Папка проекта',
  'Project name': 'Название проекта',
  Question: 'Вопрос',
  Reviewer: 'Проверяющий',
  Save: 'Сохранить',
  Search: 'Поиск',
  'Sign in': 'Войти',
  Send: 'Отправить',
  'The board moves to {path}. Agents working on it now read files from the old folder — stop them first.':
    'Доска переносится в {path}. Агенты, которые работают с ней сейчас, читают файлы из старой папки — сначала остановите их.',
  'This board is now the default': 'Эта доска теперь открывается по умолчанию',
  Title: 'Название',
  Untitled: 'Без названия',
  'Waiting for you': 'Ждёт ответа',
  agent: 'агент',
  empty: 'пусто',
  'no matches': 'нет совпадений',
  'takes the top free card in todo/': 'возьмёт верхнюю свободную карточку из todo/',
  'verifies a card in review/ that has no verdict': 'проверит карточку в review/ без вердикта',
  '{shown} of {total} cards': 'карточек: {shown} из {total}',
  'a pass over the board: checklist, unblocking, commit': 'проход по доске: чек-лист, развязка, коммит',
  '«viboard» without arguments opens the default folder, not this one.':
    'viboard без аргументов открывает папку по умолчанию, а не эту.',
  '«{title}» will be deleted with its log and attachments. It can only be restored from git history.':
    '«{title}» удалится вместе с логом и вложениями. Отменить можно только из истории git.', // архив (карточка 168)
  Archive: 'Архив',
  'Archive the card with its chats — restore it from the Archive window':
    'Архивировать карточку вместе с её чатами; вернуть её можно из окна «Архив»',
  'A card in progress cannot be archived': 'Карточка в работе — архивировать нельзя',
  'Card archived — restore it from the Archive window': 'Карточка в архиве; вернуть её можно из окна «Архив»',
  'Archive the chat — restore it from the Archive window': 'Архивировать чат; вернуть его можно из окна «Архив»',
  'Chat archived — restore it from the Archive window': 'Чат в архиве; вернуть его можно из окна «Архив»',
  'Question ignored — the chat is in the Archive window': 'Вопрос проигнорирован; чат лежит в окне «Архив»',
  'Search the archive': 'Поиск в архиве',
  'The archive is empty': 'Архив пуст',
  'Nothing found': 'Ничего не найдено',
  Restore: 'Восстановить',
  card: 'карточка',
  chat: 'чат',
  'Card restored to {column}': 'Карточка восстановлена в {column}',
  'Chat restored — it is back in the Chat list': 'Чат восстановлен — он снова в списке чатов',
  // поиск по чатам (карточка 174)
  'Search chats': 'Поиск по чатам',
  'In the archive': 'В архиве',
  // лента событий (карточка 060)
  'Agent {tag} took «{title}»': 'Агент {tag} взял «{title}»',
  'Agent {tag} took «{title}» over from {prev}': 'Агент {tag} перехватил «{title}» у {prev}',
  'Agent {tag} sent «{title}» to review': 'Агент {tag} отдал «{title}» на ревью',
  'Agent {tag} accepted «{title}»': 'Агент {tag} принял «{title}»',
  'Agent {tag} returned «{title}» with a finding': 'Агент {tag} вернул «{title}» с замечанием',
  'Agent {tag} left a verdict on «{title}»': 'Агент {tag} оставил вердикт по «{title}»',
  'Agent {tag} released «{title}»': 'Агент {tag} освободил «{title}»',
  '«{title}»: {from} → {to}': '«{title}»: {from} → {to}',
  'Agent {tag} left a note in «{title}»': 'Агент {tag} оставил запись в «{title}»',
  'Agent {tag} left a record in «{title}»': 'Агент {tag} внёс запись в «{title}»',
  'A file was attached to «{title}»': 'К карточке «{title}» прикреплён файл',
  'Card «{title}» was edited': 'Карточка «{title}» изменена',
  'New card «{title}» in {to}/': 'Новая карточка «{title}» в {to}/',
  'Card «{title}» removed': 'Карточка «{title}» удалена',
  'Card «{title}» archived': 'Карточка «{title}» в архиве',
  'Card «{title}» restored to {to}/': 'Карточка «{title}» восстановлена в {to}/',
  'Agent {tag} asked a general question': 'Агент {tag} задал общий вопрос',
  'Agent {tag} asked about «{title}»': 'Агент {tag} спросил о «{title}»',
  'Agent {tag} attached a file in the general chat': 'Агент {tag} прикрепил файл в общем чате',
  'Agent {tag} wrote in the general chat': 'Агент {tag} написал в общем чате',
  'Agent {tag} attached a file in «{title}»': 'Агент {tag} прикрепил файл в «{title}»',
  'Agent {tag} wrote in «{title}»': 'Агент {tag} написал в «{title}»',
  'The owner attached a file in the general chat': 'Владелец прикрепил файл в общем чате',
  'The owner answered in the general chat': 'Владелец ответил в общем чате',
  'The owner wrote in the general chat': 'Владелец написал в общем чате',
  'The owner attached a file in «{title}»': 'Владелец прикрепил файл в «{title}»',
  'The owner answered in «{title}»': 'Владелец ответил в «{title}»',
  'The owner wrote in «{title}»': 'Владелец написал в «{title}»',
  'General chat archived': 'Общий чат в архиве',
  'Chat «{title}» archived': 'Чат «{title}» в архиве',
  'General chat restored': 'Общий чат восстановлен',
  'Chat «{title}» restored': 'Чат «{title}» восстановлен',
  '{n} changes on the board': 'Изменений на доске: {n}',
  '+{n} more': 'Ещё {n}',
  // UD-68: замена работающей версии из временной копии
  'Update viboard': 'Обновить viboard',
  'Version {version} is ready. The running viboard will be closed — text not saved in its window is lost.':
    'Готова версия {version}. Работающий viboard будет закрыт — не сохранённый в его окне текст пропадёт.',
  'Close and update': 'Закрыть и обновить',
  Skip: 'Пропустить',
  Retry: 'Повторить',
  'Closing the running viboard and installing the update… Windows may ask a question.':
    'Закрываем работающий viboard и ставим обновление… Windows может задать вопрос.',
  'Done — viboard opens from the install folder.': 'Готово — viboard открывается из папки установки.',
  'Not updated': 'Не получилось обновить',
  'The running viboard did not close — processes {pids} are still working. Close it yourself: Task Manager (Ctrl+Shift+Esc) → Details → end every viboard-desktop.exe, then press «Retry». If that closes this window too, run the file again.':
    'Работающий viboard не закрылся — процессы {pids} всё ещё работают. Закройте его сами: Диспетчер задач (Ctrl+Shift+Esc) → Подробности → завершите все viboard-desktop.exe — и нажмите «Повторить». Если при этом закрылось и это окно, запустите файл ещё раз.',
  'The program file in the install folder is busy, and no viboard process is there. Restart the computer and run the file again.':
    'Файл программы в папке установки занят, а процессов viboard в ней нет. Перезагрузите компьютер и запустите файл ещё раз.',
  'Could not find out whether viboard is running: {detail}. Close it yourself — Task Manager (Ctrl+Shift+Esc) → Details → end every viboard-desktop.exe — and run the file again.':
    'Не удалось узнать, работает ли viboard: {detail}. Закройте его сами — Диспетчер задач (Ctrl+Shift+Esc) → Подробности → завершите все viboard-desktop.exe — и запустите файл ещё раз.',
  'The installer file did not do its job: {detail}. Run it yourself.':
    'Файл установки не сделал своё дело: {detail}. Запустите его сами.',
  'The installer finished, but the program is still the old one. Run the file again.':
    'Файл установки отработал, а программа осталась прежней. Запустите его ещё раз.',
  'General chat': 'Общий чат',
  'Not started: your first message begins it': 'Не начат: его начнёт ваше первое сообщение',
  'The first message starts the general chat': 'Первое сообщение начнёт общий чат',
  'The general chat is not started yet: your first message begins it. Agents read it with viboard inbox.':
    'Общего чата ещё нет — его начнёт ваше первое сообщение. Агенты читают его командой viboard inbox.',
  'To:': 'Кому:',
  everyone: 'всем',
};

export const locales: ReadonlyArray<{ id: Locale; label: string }> = [
  { id: 'ru', label: 'Ru' },
  { id: 'en', label: 'En' },
];

function initial(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE);
    if (saved === 'ru' || saved === 'en') return saved;
  } catch {
    /* хранилище недоступно — язык браузера */
  }
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export const locale = ref<Locale>(initial());
// <html lang> сразу равен языку интерфейса: экранный диктор и переводчик страницы не считают её русской
document.documentElement.lang = locale.value;

export function setLocale(next: Locale): void {
  locale.value = next;
  try {
    localStorage.setItem(STORAGE, next);
  } catch {
    /* без запоминания язык действует до перезагрузки */
  }
  document.documentElement.lang = next;
}

/** Текст на текущем языке; `{name}` в тексте заменяются значениями из params. */
export function t(text: string, params?: Record<string, string | number>): string {
  let out = locale.value === 'ru' ? (ru[text] ?? text) : text;
  if (params) {
    for (const [key, value] of Object.entries(params)) out = out.split(`{${key}}`).join(String(value));
  }
  return out;
}
