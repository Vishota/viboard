// Лента событий (карточка 060): что прямо сейчас происходит на доске — кто что сделал.
// События нигде не хранятся: при каждом опросе прошлая проекция доски сравнивается с новой — файлы истина (А1).

import { computed, ref } from 'vue';
import type { BoardState, CardSummary, Thread } from '@core/types';

export type ChangeKind =
  | 'take'
  | 'takeover'
  | 'review'
  | 'pass'
  | 'fail'
  | 'release'
  | 'move'
  | 'note'
  | 'verdict'
  | 'file'
  | 'edit'
  | 'new'
  | 'gone'
  | 'archived'
  | 'unarchived'
  | 'thread-new'
  | 'thread-agent'
  | 'thread-owner'
  | 'thread-archived'
  | 'thread-unarchived'
  | 'burst';

/** Одно событие: у карточки и чата — свои поля; `burst` — много изменений за один опрос. */
export interface Change {
  kind: ChangeKind;
  /** `card:<имя>` или `thread:<каталог>`: одно событие на карточку или чат за один опрос. */
  key: string;
  /** id карточки события; у общего чата — ''. */
  cardId: string;
  /** Имя папки карточки — для клика; карточки нет на доске — undefined. */
  cardName?: string;
  threadDir?: string;
  /** Заголовок карточки; у общего чата — ''. */
  title: string;
  tag?: string;
  prevTag?: string;
  from?: string;
  to?: string;
  /** Тип новой записи лога (для `note`). */
  entry?: string;
  attachment?: boolean;
  /** Первое сообщение владельца в чате — ответ на вопрос. */
  answered?: boolean;
  count?: number;
}

/** Больше столько изменений за один опрос — одна строка вместо списка: вернулись к открытой странице. */
export const BURST = 6;

const entryKey = (card: CardSummary): string =>
  card.lastEntry === null ? '' : `${card.lastEntry.time}|${card.lastEntry.tag}|${card.lastEntry.type}`;

/** Сравнить две проекции доски: что произошло между опросами. Первая проекция — база, событий нет. */
export function diffBoards(prev: BoardState | null, next: BoardState): Change[] {
  if (prev === null) return [];
  const out: Change[] = [];

  const live = new Map(next.cards.map((c) => [c.id, c] as const));
  const wasLive = new Map(prev.cards.map((c) => [c.id, c] as const));
  const away = new Map(next.archive.cards.map((c) => [c.id, c] as const));
  const wasAway = new Map(prev.archive.cards.map((c) => [c.id, c] as const));
  const titleOf = (id: string): string => {
    const card = live.get(id) ?? wasLive.get(id) ?? away.get(id) ?? wasAway.get(id);
    return card === undefined ? id : card.title || card.id;
  };
  const nameOf = (id: string): string | undefined => live.get(id)?.name ?? wasLive.get(id)?.name;

  // --- чаты: новый тред, новые сообщения ---
  const beforeThreads = new Map(prev.questions.map((q) => [q.dir, q] as const));
  const wasArchivedThreads = new Map(prev.archive.threads.map((x) => [x.dir, x] as const));
  const newThreads = new Set<string>(); // id карточек, о которых спросили в этом опросе
  const ownerWrote = new Set<string>(); // id карточек, где владелец написал в этом опросе
  const threadBase = (thread: Thread): Pick<Change, 'key' | 'cardId' | 'cardName' | 'threadDir' | 'title'> => ({
    key: `thread:${thread.dir}`,
    cardId: thread.card,
    cardName: thread.card === '' ? undefined : nameOf(thread.card),
    threadDir: thread.dir,
    title: thread.card === '' ? '' : titleOf(thread.card),
  });
  for (const thread of next.questions) {
    const old = beforeThreads.get(thread.dir);
    if (old === undefined) {
      if (wasArchivedThreads.has(thread.dir)) continue; // вернувшийся из архива чат объявит раздел архива
      // общий чат начинает владелец (карточка 231): это его сообщение, а не вопрос агента
      if (thread.messages[0]?.side === 'user') {
        ownerWrote.add(thread.card);
        out.push({ ...threadBase(thread), kind: 'thread-owner', attachment: false, answered: false });
        continue;
      }
      newThreads.add(thread.card);
      out.push({ ...threadBase(thread), kind: 'thread-new', tag: thread.messages[0]?.session });
      continue;
    }
    const last = thread.messages.slice(old.messages.length).at(-1);
    if (last === undefined) continue;
    if (last.side === 'user') {
      ownerWrote.add(thread.card);
      out.push({
        ...threadBase(thread),
        kind: 'thread-owner',
        attachment: last.attachment !== null,
        answered: !old.answered,
      });
    } else {
      out.push({
        ...threadBase(thread),
        kind: 'thread-agent',
        tag: last.session,
        attachment: last.attachment !== null,
      });
    }
  }

  // --- карточки ---
  // папка переименовывается при смене проекта: карточка та же, если совпадает id
  const before = new Map(prev.cards.map((c) => [c.name, c] as const));
  const wasByNameOrId = (now: CardSummary): CardSummary | undefined =>
    before.get(now.name) ?? prev.cards.find((c) => c.id === now.id);
  const nowArchived = new Map(next.archive.cards.map((c) => [c.name, c] as const));
  const wasArchived = new Map(prev.archive.cards.map((c) => [c.name, c] as const));
  const goneIds = new Set<string>(); // ушли в архив при этом опросе — их чаты не анонсируются
  const backIds = new Set<string>(); // вернулись из архива — их чаты тоже
  for (const now of next.cards) {
    const was = wasByNameOrId(now);
    const base = { key: `card:${now.name}`, cardId: now.id, cardName: now.name, title: now.title || now.id };
    if (was === undefined) {
      if (wasArchived.has(now.name)) {
        backIds.add(now.id);
        out.push({ ...base, kind: 'unarchived', to: now.column });
      } else {
        out.push({ ...base, kind: 'new', to: now.column });
      }
      continue;
    }
    const lockOn = was.lockedBy === null && now.lockedBy !== null;
    const swap = was.lockedBy !== null && now.lockedBy !== null && was.lockedBy !== now.lockedBy;
    const lockOff = was.lockedBy !== null && now.lockedBy === null;
    const moved = was.column !== now.column;
    const entryChanged = entryKey(was) !== entryKey(now);
    const holder = was.lockedBy ?? undefined;
    const tag = entryChanged ? now.lastEntry?.tag : undefined;
    // вопрос и ответ видны из чата — карточка о них молчит
    const chatTells = newThreads.has(now.id) || ownerWrote.has(now.id);
    // запись «review» — шаг с вердиктом: сдал, принял или вернул; кто — из записи
    const reviewed = entryChanged && now.lastEntry?.type === 'review';

    if (lockOn) out.push({ ...base, kind: 'take', tag: now.lockedBy ?? undefined });
    else if (swap) out.push({ ...base, kind: 'takeover', tag: now.lockedBy ?? undefined, prevTag: holder });
    else if (reviewed && moved && now.column === 'review') out.push({ ...base, kind: 'review', tag });
    else if (reviewed && moved && was.column === 'review')
      out.push({ ...base, kind: now.column === 'done' ? 'pass' : 'fail', tag });
    else if (reviewed) out.push({ ...base, kind: 'verdict', tag });
    else if (moved) {
      if (!chatTells) out.push({ ...base, kind: 'move', from: was.column, to: now.column });
    } else if (lockOff) {
      if (!chatTells) out.push({ ...base, kind: 'release', tag: holder });
    } else if (entryChanged) {
      const type = now.lastEntry?.type;
      if (type !== 'question' && type !== 'answer' && !chatTells) out.push({ ...base, kind: 'note', tag, entry: type });
    } else if (was.assets !== now.assets) out.push({ ...base, kind: 'file' });
    else if (
      was.name !== now.name ||
      was.title !== now.title ||
      was.priority !== now.priority ||
      was.project !== now.project ||
      was.labels.join('|') !== now.labels.join('|')
    ) {
      out.push({ ...base, kind: 'edit' });
    }
  }
  for (const was of prev.cards) {
    if (live.has(was.id)) continue; // переименованная остаётся той же карточкой
    const base = { key: `card:${was.name}`, cardId: was.id, cardName: was.name, title: was.title || was.id };
    if (nowArchived.has(was.name)) {
      goneIds.add(was.id);
      out.push({ ...base, kind: 'archived' });
    } else {
      out.push({ ...base, kind: 'gone' });
    }
  }

  // --- чаты в архиве и обратно ---
  const nowArchivedThreads = new Map(next.archive.threads.map((x) => [x.dir, x] as const));
  const liveDirs = new Set(next.questions.map((q) => q.dir));
  const awayBase = (dir: string, cardId: string): Change => ({
    key: `thread:${dir}`,
    cardId,
    cardName: cardId === '' ? undefined : nameOf(cardId),
    threadDir: dir,
    title: cardId === '' ? '' : titleOf(cardId),
    kind: 'thread-archived',
  });
  for (const dir of beforeThreads.keys()) {
    if (liveDirs.has(dir) || !nowArchivedThreads.has(dir)) continue;
    out.push(awayBase(dir, beforeThreads.get(dir)?.card ?? ''));
  }
  for (const [dir, thread] of wasArchivedThreads) {
    if (nowArchivedThreads.has(dir) || !liveDirs.has(dir)) continue;
    out.push({ ...awayBase(dir, thread.card), kind: 'thread-unarchived' });
  }

  // чаты, ушедшие в архив и вернувшиеся вместе со своей карточкой, не анонсируются — карточка сказала сама
  const events = out.filter(
    (event) =>
      event.threadDir === undefined ||
      !event.kind.startsWith('thread-') ||
      (!goneIds.has(event.cardId) && !backIds.has(event.cardId)),
  );
  if (events.length > BURST) return [{ kind: 'burst', key: 'burst', cardId: '', title: '', count: events.length }];
  return events;
}

export interface Item {
  id: number;
  text: string;
  cardName?: string;
  threadDir?: string;
  /** Мс; при паузе (hover) время стоит. */
  expires: number;
}

/** Сколько живёт уведомление и сколько их держат в памяти. */
export const TTL_MS = 9000;
export const MAX_ITEMS = 20;
/** Сколько своё действие не анонсируется: результат и так виден и уже со своим уведомлением. */
const OWN_MS = 6000;

/** Живые уведомления, новые сверху. */
export const activity = ref<Item[]>([]);
export const clock = ref(Date.now());
export const pausedSince = ref<number | null>(null);
/** Время ленты: при hover стоит. */
export const now = computed(() => pausedSince.value ?? clock.value);

let nextId = 1;
let snapshot: BoardState | null = null;
const own: { cardName?: string; threadDir?: string; cardId?: string; until: number }[] = [];

/** Своё действие (клик в интерфейсе): лента о нём молчит. */
export function expectActivity(target: { cardName?: string; threadDir?: string; cardId?: string } = {}): void {
  const cardId =
    target.cardId ??
    (target.threadDir === undefined ? undefined : snapshot?.questions.find((q) => q.dir === target.threadDir)?.card);
  own.push({ ...target, cardId, until: Date.now() + OWN_MS });
}

/** Цель уведомления — для клика: карточка или чат. */
export type ItemTarget = Pick<Item, 'cardName' | 'threadDir'>;

/** События одного опроса — одним пакетом сверху, в порядке чтения; прошлая стопка остаётся ниже. */
export function pushItems(batch: ({ text: string } & ItemTarget)[]): void {
  const expires = now.value + TTL_MS;
  const fresh = batch.map((item) => ({ id: nextId++, expires, ...item }));
  activity.value = [...fresh, ...activity.value].slice(0, MAX_ITEMS);
}

/** Новое уведомление сверху; лишние за пределами MAX_ITEMS уходят. */
export function pushItem(text: string, target: ItemTarget = {}): void {
  pushItems([{ text, ...target }]);
}

/** Новая проекция доски: сравнить с прежней; возвращает чужие изменения — их и объявляют. */
export function onBoardState(prev: BoardState | null, next: BoardState): Change[] {
  snapshot = next;
  const at = Date.now();
  while (own.length > 0 && (own[0]?.until ?? Infinity) <= at) own.shift();
  const mine = (event: Change): boolean =>
    own.some(
      (o) =>
        (event.cardName !== undefined && o.cardName === event.cardName) ||
        (event.threadDir !== undefined && o.threadDir === event.threadDir) ||
        (event.cardId !== '' && event.cardId === o.cardId),
    );
  // другая доска — не изменение этой: первая проекция новой доски становится базой
  const same = prev !== null && prev.board.path === next.board.path;
  const all = diffBoards(same ? prev : null, next);
  return all.filter((event) => !mine(event));
}

/** Тик ленты: убрать то, что отжило. При паузе ничего не исчезает. */
export function tickActivity(): void {
  clock.value = Date.now();
  if (pausedSince.value === null) activity.value = activity.value.filter((item) => item.expires > clock.value);
}

export function pauseActivity(): void {
  if (pausedSince.value === null) pausedSince.value = Date.now();
}

export function resumeActivity(): void {
  if (pausedSince.value === null) return;
  const held = Date.now() - pausedSince.value;
  pausedSince.value = null;
  clock.value = Date.now();
  activity.value = activity.value.map((item) => ({ ...item, expires: item.expires + held }));
}

/** Тестам и перезагрузке доски: очистить ленту и память о своих действиях. */
export function resetActivity(): void {
  activity.value = [];
  own.length = 0;
  pausedSince.value = null;
  snapshot = null;
}
