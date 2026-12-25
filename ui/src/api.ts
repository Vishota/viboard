import type {
  AccessState,
  ArchivedCard,
  BoardState,
  CardDetail,
  CardPatch,
  AutostartState,
  CardSummary,
  MoveResult,
  Project,
  PromptName,
  SyncInfo,
} from '@core/types';
import type { ReplaceResult, TelegramState } from '@core/types';
import { expectActivity } from './activity';

/** Ошибка API с готовым текстом для владельца (сервер присылает { error }). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (response.ok) return (await response.json()) as T;
  let message = `HTTP ${response.status}`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string') message = body.error;
  } catch {
    /* ответ не JSON — оставляем статус */
  }
  throw new ApiError(message, response.status);
}

const get = <T>(path: string): Promise<T> =>
  fetch(path, { headers: { Accept: 'application/json' } }).then((r) => parse<T>(r));

const post = <T>(path: string, body: unknown = {}): Promise<T> =>
  fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => parse<T>(r));

const upload = <T>(path: string, file: Blob): Promise<T> =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }).then((r) =>
    parse<T>(r),
  );

const query = (params: Record<string, string>): string => new URLSearchParams(params).toString();

/** Лента событий (карточка 060): о своём действии она молчит — результат и так виден. */
const own = <T>(request: Promise<T>, target: Parameters<typeof expectActivity>[0]): Promise<T> => {
  expectActivity(target);
  return request;
};

export const assetUrl = (params: Record<string, string>): string => `/api/asset?${query(params)}`;
export const chatAssetUrl = (params: Record<string, string>): string => `/api/chat-asset?${query(params)}`;

export const api = {
  state: (): Promise<BoardState> => get('/api/state'),
  card: (name: string): Promise<CardDetail> => get(`/api/card?name=${encodeURIComponent(name)}`),
  prompt: (name: string, role: PromptName): Promise<{ prompt: string }> => get(`/api/prompt?${query({ name, role })}`),
  createCard: (body: {
    title: string;
    body: string;
    project: string;
    priority: number;
    labels?: string[];
  }): Promise<{ card: CardSummary }> =>
    post<{ card: CardSummary }>('/api/card', body).then((result) => {
      expectActivity({ cardName: result.card.name, cardId: result.card.id });
      return result;
    }),
  editCard: (body: CardPatch & { name: string }): Promise<{ card: CardSummary }> =>
    post<{ card: CardSummary }>('/api/card/edit', body).then((result) => {
      expectActivity({ cardName: body.name, cardId: result.card.id }); // папка могла переименоваться
      return result;
    }),
  moveCard: (name: string, to: string): Promise<{ card: CardSummary }> =>
    own(post('/api/card/move', { name, to }), { cardName: name }),
  deleteCard: (name: string): Promise<{ column: string }> =>
    own(post('/api/card/delete', { name }), { cardName: name }),
  addColumn: (name: string): Promise<{ added: string }> => post('/api/columns', { action: 'add', name }),
  deleteColumn: (name: string): Promise<{ deleted: string }> => post('/api/columns', { action: 'delete', name }),
  addProject: (body: { name: string; path: string }): Promise<{ project: Project }> => post('/api/project', body),
  /** Карточка 231: `to` — теги сессий, кому сообщение общего чата; без них — всем. */
  sendMessage: (thread: string, text: string, to: string[] = []): Promise<{ file: string }> =>
    own(post('/api/chat', { q: thread, text, ...(to.length > 0 ? { to } : {}) }), { threadDir: thread }),
  /** Карточка 231: общий чат начинает владелец — первым сообщением. */
  startGeneralChat: (text: string, to: string[] = []): Promise<{ q: string }> =>
    post<{ q: string }>('/api/chat/general', { text, ...(to.length > 0 ? { to } : {}) }).then((result) => {
      expectActivity({ threadDir: result.q }); // свой новый чат лента не объявляет
      return result;
    }),
  /** Архив (карточка 168): карточка уходит и возвращается вместе со своими чатами, чат — сам. */
  archiveCard: (name: string): Promise<{ card: ArchivedCard }> =>
    own(post('/api/card/archive', { name }), { cardName: name }),
  unarchiveCard: (name: string): Promise<{ card: CardSummary }> =>
    own(post('/api/card/unarchive', { name }), { cardName: name }),
  archiveThread: (thread: string): Promise<{ q: string }> =>
    own(post('/api/thread/archive', { q: thread }), { threadDir: thread }),
  unarchiveThread: (thread: string): Promise<{ q: string }> =>
    own(post('/api/thread/unarchive', { q: thread }), { threadDir: thread }),
  attachCard: (name: string, file: Blob, filename: string): Promise<{ file: string }> =>
    own(upload(`/api/attach?${query({ card: name, name: filename })}`, file), { cardName: name }),
  attachThread: (thread: string, file: Blob, name: string): Promise<{ file: string }> =>
    own(upload(`/api/chat-attach?${query({ q: thread, name })}`, file), { threadDir: thread }),
  login: (password: string): Promise<{ ok: true }> => post('/api/login', { password }),
  /** Автозапуск при входе (карточка 181): состояние спрашивается у системы, переключается только с этого устройства. */
  autostart: (): Promise<AutostartState> => get('/api/autostart'),
  autostartSet: (on: boolean): Promise<AutostartState> => post('/api/autostart', { on }),
  /** Уведомления чатов в Telegram через visendx (карточка 186): токен — только на запись, уходит команде в stdin. */
  telegram: (): Promise<TelegramState> => get('/api/telegram'),
  telegramSet: (on: boolean): Promise<TelegramState> => post('/api/telegram', { on }),
  telegramToken: (token: string, chatId: string): Promise<TelegramState> =>
    post('/api/telegram/token', { token, chatId }),
  /** Замена работающей версии (UD-68): есть только у временной копии в оболочке exe. */
  replace: (): Promise<{ available: boolean; launcher?: string }> => get('/api/replace'),
  replaceRun: (): Promise<ReplaceResult> => post('/api/replace'),
  boardDefault: (): Promise<unknown> => post('/api/board/default'),
  /** Удалённый доступ (UD-55): состояние — без записи, остальное — действия владельца на этом устройстве. */
  access: (): Promise<AccessState> => get('/api/access'),
  accessInstall: (): Promise<AccessState> => post('/api/access/install'),
  accessOpen: (): Promise<AccessState> => post('/api/access/open'),
  accessKey: (): Promise<AccessState> => post('/api/access/key'),
  accessClose: (): Promise<AccessState> => post('/api/access/close'),
  accessRevoke: (id: string): Promise<AccessState> => post('/api/access/revoke', { id }),
  /** Карточка 049: подключить remote, переключить автосинхронизацию или синхронизировать сейчас. */
  sync: (body: { remote?: string; autoPull?: boolean; autoPush?: boolean; action?: 'now' } = {}): Promise<SyncInfo> =>
    post('/api/sync', body),
  boardMigrate: (path: string, force = false): Promise<MoveResult> => post('/api/board/migrate', { path, force }),
};
