import type { FieldValue } from './frontmatter.js';

/** Вердикт записи type: review — «готово к проверке» (исполнитель), pass/fail (проверяющий). */
export type Verdict = 'ready' | 'pass' | 'fail';

/** Тексты заданий для сессий; `board` — строка для «Connect an agent». */
export type Role = 'executor' | 'reviewer' | 'manager';
export type PromptName = Role | 'board';

/** Проект из projects.yml: id → имя и каталог, где агент работает по карточкам проекта. */
export interface Project {
  id: string;
  name: string;
  path: string;
}

/** Карточка = каталог в колонке; статус — имя колонки, занятость — наличие lock-<тег>. */
export interface Card {
  board: string;
  column: string;
  dir: string;
  /** Имя каталога: <проект>-P<приоритет>-<NNN>-<слаг>. */
  name: string;
  /** Стабильный id: <NNN>-<слаг> — на него ссылаются, его ищут. */
  id: string;
  slug: string;
  project: string;
  priority: number;
  title: string;
  meta: Record<string, FieldValue>;
  body: string;
  lockedBy: string | null;
  lockedAt: number | null;
  log: string[];
  assets: string[];
  /** Ярлыки из frontmatter (карточка 059); agent — карточка создана агентом. */
  labels: string[];
}

/** Карточка для списка (опрос UI): без тела и с счётчиками вместо листингов. */
export interface CardSummary {
  name: string;
  id: string;
  slug: string;
  column: string;
  project: string;
  priority: number;
  title: string;
  lockedBy: string | null;
  lockedAt: number | null;
  assets: number;
  log: number;
  /** Владелец ответил на вопрос агента: в логе есть запись answer (карточка 057). */
  answered: boolean;
  labels: string[];
  /** Последняя запись лога — время, тег и тип из имени файла (карточка 060: лента событий). */
  lastEntry: { time: string; tag: string; type: string } | null;
}

export interface CardInput {
  project: string;
  title: string;
  body: string;
  priority?: number;
  /** Колонка создания; по умолчанию todo (или первая). */
  column?: string;
  /** Короткое имя для каталога; по умолчанию — из названия. */
  slug?: string;
  labels?: string[];
}

export interface CardPatch {
  title?: string;
  body?: string;
  project?: string;
  priority?: number;
  labels?: string[];
}

export interface LogEntry {
  file: string;
  /** UTC-секунда из имени. */
  time: string;
  tag: string;
  type: string;
  card: string;
  verdict: Verdict | null;
  text: string;
}

export interface CardDetail {
  card: Card;
  entries: LogEntry[];
  assetSizes: Record<string, number>;
}

export type Side = 'agent' | 'user';

export interface Message {
  side: Side;
  session: string;
  /** ms; null — первое сообщение агента (время — в имени каталога треда). */
  time: number | null;
  body: string;
  /** Имя файла-вложения либо null. */
  attachment: string | null;
  /** Карточка 231: кому сообщение общего чата — теги сессий; пусто — всем. */
  to: string[];
}

/** Тред чата = каталог в questions/: README агента, ответ владельца, сообщения, вложения. */
export interface Thread {
  dir: string;
  /** id карточки, к которой вопрос; '' — общий чат (его начинает владелец, карточка 231). */
  card: string;
  created: string;
  answered: boolean;
  lastFrom: Side;
  messages: Message[];
}

export type FindingLevel = 'error' | 'warn' | 'info';

export interface Finding {
  level: FindingLevel;
  text: string;
}

/** Синхронизация доски через git (карточка 049); логика — в sync.ts. */
export interface SyncSettings {
  autoPull: boolean;
  autoPush: boolean;
}

export type SyncState = 'off' | 'clean' | 'dirty' | 'conflict' | 'error';

export interface SyncInfo {
  /** git есть и доска — корень своего репозитория; иначе синхронизация невозможна. */
  available: boolean;
  /** Почему недоступно — показать владельцу: нет бинарника git, папка не репозиторий, чужой репозиторий. */
  reason: 'no-git' | 'no-repo' | 'inside-repo' | null;
  /** Адрес origin; пусто — доска ещё не подключена к удалённому репозиторию. */
  remote: string;
  branch: string;
  autoPull: boolean;
  autoPush: boolean;
  state: SyncState;
  /** Незакоммиченные изменения и неотправленные коммиты. */
  pending: number;
  /** Последняя ошибка или пояснение конфликта — показать владельцу. */
  message: string;
}

/** Всё, что UI нужно для отрисовки: проекция файловой системы, без собственного состояния. */
export interface BoardState {
  root: string;
  board: { path: string; source: string; defaultPath: string; isDefault: boolean; exists: boolean };
  version: string;
  columns: string[];
  cards: CardSummary[];
  projects: Project[];
  questions: Thread[];
  /** Архив (карточка 168): карточки и треды вне колонок. */
  archive: ArchiveState;
  /** Синхронизация доски через git (карточка 049). */
  sync: SyncInfo;
  /** Тексты заданий для новых сессий (тот же источник, что `viboard prompt`). */
  prompts: Record<'executor' | 'reviewer' | 'manager' | 'board', string>;
  /** Известные ярлыки доски (карточка 059). */
  labels: string[];
  protocol: { installed: string | null; current: string };
}

// --- одна доска на устройство (карточка 047) ---

export interface Config {
  /** Папка доски по умолчанию; отсутствует — ~/.viboard/board. */
  board?: string;
  /** Автозапуск при входе в систему (карточка 181); отсутствует — включён, пока владелец не выключил. */
  autostart?: boolean;
  /** Новые сообщения агентов в чатах уходят в Telegram через visendx (карточка 186, UD-65). */
  telegram?: boolean;
}

/** Уведомления чатов глазами окна настроек (карточка 186). */
export interface TelegramState {
  on: boolean;
  /** Последняя неудача отправки — показать владельцу; null — всё уходит. */
  lastError: string | null;
}

/**
 * Чем кончилась замена работающей версии (UD-68). ok — программа заменена и сейчас откроется из папки установки;
 * иначе reason говорит, что именно не вышло, чтобы окно объяснило, что делать дальше.
 */
export interface ReplaceResult {
  ok: boolean;
  /** processes — работает и не закрылась; check — не удалось узнать, работает ли; start — не запустился или не отработал файл-лаунчер; unchanged — лаунчер отработал, а программа на месте прежняя. */
  reason?: 'processes' | 'check' | 'start' | 'unchanged';
  detail?: string;
  /** Процессы, которые остались работать. */
  pids?: number[];
}

/** Замена работающей версии (UD-68): есть только у временной копии в оболочке exe, пока программа запущена. */
export interface ReplaceControl {
  /** Папка установки и файл, который ставит новую версию, — чтобы окно сказало, что делать самому. */
  info(): { launcher: string };
  /** Закрыть работающую программу и заменить её; при успехе приложение выходит само. */
  replace(): Promise<ReplaceResult>;
}

/** Автозапуск глазами окна настроек (карточка 181): без оболочки (npm-версия, Linux) переключателя нет. */
export interface AutostartState {
  available: boolean;
  on: boolean | null;
}

export type BoardSource = 'flag' | 'env' | 'config' | 'default';

export interface BoardInfo {
  path: string;
  source: BoardSource;
  /** Папка, в которую приходит запуск без аргументов. */
  defaultPath: string;
  isDefault: boolean;
  exists: boolean;
}

export interface MoveResult {
  from: string;
  to: string;
  files: number;
  /** Файлы, которые не удалось удалить из старой папки (заняты процессами); копия в новой папке полная. */
  leftBehind: string[];
  /** Локи, снятые вместе со старой папкой при --force. */
  forcedLocks: string[];
  /** Сменился ли default: только когда переносили доску по умолчанию. */
  defaultChanged: boolean;
  /** Какая папка теперь default. */
  defaultPath: string;
}

// --- удалённый доступ (UD-55): логика — в access.ts и tunnel.ts; типы здесь, чтобы интерфейс не тянул node ---

/** Подключённое устройство: своя сессия с cookie, её можно отозвать. */
export interface Device {
  id: string;
  /** Как устройство назвалось по браузеру: «iPhone · Safari». */
  name: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface TunnelTool {
  state: 'ready' | 'missing';
  /** Откуда клиент туннеля: вшит в exe или поставлен по согласию владельца. */
  source: 'bundled' | 'installed' | null;
}

export interface AccessState {
  tool: TunnelTool;
  /** Точная версия virunx, с которой работает эта версия viboard. */
  toolVersion: string;
  /** Доступ открыт: туннель поднят. */
  on: boolean;
  /** Публичная ссылка туннеля. */
  url: string | null;
  /** Ключ для нового устройства: одноразовый, гаснет через две минуты или первым успехом. */
  key: { value: string; expiresAt: number } | null;
  devices: Device[];
  /** Последняя неудача туннеля — показать владельцу. */
  error: string | null;
}

/** Карточка в архиве (168): колонка, откуда ушла, записывается при архивации. */
export interface ArchivedCard {
  id: string;
  name: string;
  project: string;
  priority: number;
  title: string;
  labels: string[];
  from: string;
  archivedAt: string;
}

/** Тред в архиве (168): заголовок — первая строка первого сообщения. */
export interface ArchivedThread {
  dir: string;
  card: string;
  created: string;
  title: string;
}

export interface ArchiveState {
  cards: ArchivedCard[];
  threads: ArchivedThread[];
}
