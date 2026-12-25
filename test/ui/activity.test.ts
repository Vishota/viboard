import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { BoardState, CardSummary, Thread } from '../../src/core/types.js';
import {
  activity,
  BURST,
  diffBoards,
  expectActivity,
  MAX_ITEMS,
  onBoardState,
  pauseActivity,
  pushItem,
  pushItems,
  resetActivity,
  resumeActivity,
  tickActivity,
  TTL_MS,
} from '../../ui/src/activity';
import ActivityHost from '../../ui/src/components/ActivityHost.vue';
import { setLocale } from '../../ui/src/i18n';
import { modals } from '../../ui/src/modal';
import { activeThread, chatOpen, state } from '../../ui/src/store';

const card = (extra: Partial<CardSummary> = {}): CardSummary => ({
  name: 'app-001-x',
  id: '001-x',
  slug: 'x',
  column: 'todo',
  project: 'app',
  priority: 3,
  title: 'Задача',
  lockedBy: null,
  lockedAt: null,
  assets: 0,
  log: 0,
  answered: false,
  labels: [] as string[],
  lastEntry: null,
  ...extra,
});
const other = (extra: Partial<CardSummary> = {}): CardSummary =>
  card({ id: '002-y', name: 'app-002-y', slug: 'y', title: 'Другая', ...extra });
const entry = (time: string, tag: string, type: string): NonNullable<CardSummary['lastEntry']> => ({ time, tag, type });
const message = (side: 'agent' | 'user', session: string, body: string) => ({
  side,
  session,
  time: Date.parse('2026-11-23T10:00:00Z'),
  body,
  attachment: null,
  to: [],
});
const DIR = '2026-11-23T100000Z-aaaa1111-001-x-q';
const thread = (messages: Thread['messages'], extra: Partial<Thread> = {}): Thread => ({
  dir: DIR,
  card: '001-x',
  created: '2026-11-23T100000Z',
  answered: messages.some((m) => m.side === 'user'),
  lastFrom: messages.at(-1)?.side ?? 'agent',
  messages,
  ...extra,
});
/** Доска сцены: карточки — массив (вторым аргументом — чаты и архив) или один объект-патч. */
const board = (
  cardsOrPatch: CardSummary[] | Partial<BoardState> = {},
  patch: Partial<BoardState> = {},
): BoardState => ({
  root: 'C:/boards/demo',
  board: { path: 'C:/boards/demo', source: 'default', defaultPath: 'C:/boards/demo', isDefault: true, exists: true },
  version: '0.1.0',
  columns: ['backlog', 'todo', 'doing', 'blocked', 'review', 'done'],
  cards: [],
  projects: [{ id: 'app', name: 'Приложение', path: 'C:/proj/app' }],
  questions: [],
  archive: { cards: [], threads: [] },
  prompts: { board: 'b', executor: 'e', reviewer: 'r', manager: 'm' },
  labels: [],
  protocol: { installed: '0.1.0', current: '0.1.0' },
  sync: {
    available: false,
    reason: 'no-repo',
    remote: '',
    branch: '',
    autoPull: true,
    autoPush: true,
    state: 'off',
    pending: 0,
    message: '',
  },
  ...(Array.isArray(cardsOrPatch) ? { cards: cardsOrPatch } : cardsOrPatch),
  ...patch,
});
/** События двух опросов — вид и тег: так читается вся сцена целиком. */
const scene = (prev: BoardState, next: BoardState): string[] =>
  diffBoards(prev, next).map((e) => (e.tag === undefined ? e.kind : `${e.kind}:${e.tag}`));
const QUESTION = thread([message('agent', 'aaaa1111', 'A или B?')]);
const ANSWERED = thread([message('agent', 'aaaa1111', 'A или B?'), message('user', 'owner', 'A')]);
const archivedThread = { dir: DIR, card: '001-x', created: '2026-11-23T100000Z', title: 'A или B?' };
const archivedCard = {
  id: '001-x',
  name: 'app-001-x',
  project: 'app',
  priority: 3,
  title: 'Задача',
  labels: [] as string[],
  from: 'done',
  archivedAt: '2026-11-23T120000Z',
};

describe('лента событий: что произошло между опросами (карточка 060)', () => {
  it('первая проекция — база: событий нет', () => {
    expect(diffBoards(null, board([card()]))).toEqual([]);
  });

  it('агент взял карточку: лок появился — одно событие, тег из лока', () => {
    expect(
      diffBoards(
        board([card()]),
        board([
          card({ column: 'doing', lockedBy: 'aaaa1111', lastEntry: entry('2026-11-23T100000Z', 'aaaa1111', 'note') }),
        ]),
      ),
    ).toMatchObject([
      { kind: 'take', tag: 'aaaa1111', title: 'Задача', cardId: '001-x', cardName: 'app-001-x', key: 'card:app-001-x' },
    ]);
  });

  it('перехват: лок сменил владельца', () => {
    const events = diffBoards(
      board([card({ column: 'doing', lockedBy: 'aaaa1111' })]),
      board([card({ column: 'doing', lockedBy: 'bbbb2222' })]),
    );
    expect(events).toMatchObject([{ kind: 'takeover', tag: 'bbbb2222', prevTag: 'aaaa1111' }]);
  });

  it('агент спросил: новый чат говорит сам, карточка молчит (запись question, колонка blocked)', () => {
    expect(
      scene(
        board([card({ column: 'doing', lockedBy: 'aaaa1111' })]),
        board(
          [
            card({
              column: 'blocked',
              lockedBy: 'aaaa1111',
              lastEntry: entry('2026-11-23T100500Z', 'aaaa1111', 'question'),
            }),
          ],
          { questions: [QUESTION] },
        ),
      ),
    ).toEqual(['thread-new:aaaa1111']);
  });

  it('владелец ответил: чат говорит сам — лок снят, карточка вернулась в todo, запись answer', () => {
    const events = diffBoards(
      board([card({ column: 'blocked', lockedBy: 'aaaa1111' })], { questions: [QUESTION] }),
      board([card({ column: 'todo', answered: true, lastEntry: entry('2026-11-23T101000Z', 'owner', 'answer') })], {
        questions: [ANSWERED],
      }),
    );
    expect(events).toMatchObject([{ kind: 'thread-owner', answered: true, threadDir: DIR }]);
    expect(events).toHaveLength(1);
  });

  it('агент написал в чате; вложение — тоже сообщение', () => {
    const shot = {
      ...message('agent', 'aaaa1111', 'Скриншот'),
      attachment: '2026-11-23T103000Z-aaaa1111-att-shot.png',
    };
    expect(
      diffBoards(
        board([card()], { questions: [ANSWERED] }),
        board([card()], { questions: [thread([...ANSWERED.messages, shot])] }),
      ),
    ).toMatchObject([{ kind: 'thread-agent', tag: 'aaaa1111', attachment: true }]);
  });

  it('сдал на ревью, принял, вернул с замечанием — кто, из записи', () => {
    const doing = board([card({ column: 'doing', lockedBy: 'aaaa1111' })]);
    const review = board([card({ column: 'review', lastEntry: entry('2026-11-23T110000Z', 'aaaa1111', 'review') })]);
    const done = board([card({ column: 'done', lastEntry: entry('2026-11-23T120000Z', 'cccc3333', 'review') })]);
    const back = board([card({ column: 'doing', lastEntry: entry('2026-11-23T120000Z', 'cccc3333', 'review') })]);
    expect(scene(doing, review)).toEqual(['review:aaaa1111']);
    expect(scene(review, done)).toEqual(['pass:cccc3333']);
    expect(scene(review, back)).toEqual(['fail:cccc3333']);
    // гонка: запись вердикта и перемещение карточки — в разных опросах
    expect(
      scene(review, board([card({ column: 'review', lastEntry: entry('2026-11-23T120000Z', 'cccc3333', 'review') })])),
    ).toEqual(['verdict:cccc3333']);
  });

  it('просто перемещение, вложение, правка, новая карточка, удалённая', () => {
    expect(diffBoards(board([card()]), board([card({ column: 'backlog' })]))).toMatchObject([
      { kind: 'move', from: 'todo', to: 'backlog' },
    ]);
    expect(scene(board([card()]), board([card({ assets: 1 })]))).toEqual(['file']);
    expect(scene(board([card()]), board([card({ title: 'Новое' })]))).toEqual(['edit']);
    expect(diffBoards(board(), board([card()]))).toMatchObject([{ kind: 'new', to: 'todo' }]);
    expect(scene(board([card()]), board())).toEqual(['gone']);
  });

  it('запись без других изменений: заметка агента', () => {
    expect(
      scene(board([card()]), board([card({ lastEntry: entry('2026-11-23T100000Z', 'aaaa1111', 'note') })])),
    ).toEqual(['note:aaaa1111']);
  });

  it('архив: карточка ушла со своими чатами — одно событие; вернулась — тоже', () => {
    const before = board([card({ column: 'done' })], { questions: [ANSWERED] });
    const away = board({ archive: { cards: [archivedCard], threads: [archivedThread] } });
    expect(scene(before, away)).toEqual(['archived']);
    expect(scene(away, before)).toEqual(['unarchived']);
  });

  it('чат ушёл в архив сам и вернулся сам', () => {
    const before = board([card()], { questions: [ANSWERED] });
    const away = board([card()], { archive: { cards: [], threads: [archivedThread] } });
    expect(scene(before, away)).toEqual(['thread-archived']);
    expect(scene(away, before)).toEqual(['thread-unarchived']);
  });

  it('общий чат (без карточки) узнаётся по пустому id', () => {
    const general = thread([message('agent', 'aaaa1111', 'Общий вопрос')], {
      dir: '2026-11-23T100000Z-aaaa1111---q',
      card: '',
    });
    expect(diffBoards(board(), board({ questions: [general] }))).toMatchObject([
      { kind: 'thread-new', cardId: '', title: '' },
    ]);
  });

  it('общий чат, начатый владельцем (карточка 231), — его сообщение, а не вопрос агента', () => {
    const fresh = thread([message('user', 'owner', 'Дальше делай 279')], {
      dir: '2026-12-25T100000Z-owner---q',
      card: '',
    });
    expect(diffBoards(board(), board({ questions: [fresh] }))).toMatchObject([
      { kind: 'thread-owner', cardId: '', title: '', attachment: false, answered: false },
    ]);
  });

  it('много изменений за один опрос — одна строка вместо списка', () => {
    const many = (n: number): BoardState =>
      board([card(), ...Array.from({ length: n }, (_, i) => other({ id: `1${i}-y`, name: `app-1${i}-y`, slug: 'y' }))]);
    expect(scene(many(BURST), many(0))).toHaveLength(BURST);
    expect(diffBoards(many(BURST + 1), many(0))).toEqual([
      { kind: 'burst', key: 'burst', cardId: '', title: '', count: BURST + 1 },
    ]);
  });

  it('другая доска — не изменение этой: первая проекция становится базой', () => {
    resetActivity();
    const there = board([card()], { root: 'C:/boards/other', board: { ...board().board, path: 'C:/boards/other' } });
    expect(diffBoards(board([card()]), board([other()]))).toHaveLength(2);
    expect(onBoardState(board([card()]), there)).toEqual([]);
    expect(onBoardState(there, { ...there, cards: [card(), other()] })).toMatchObject([
      { kind: 'new', cardId: '002-y' },
    ]);
  });
});

describe('лента событий: свои действия не анонсируются', () => {
  beforeEach(() => {
    resetActivity();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('своя карточка молчит, чужое в том же опросе — объявляется', () => {
    const before = board([card(), other()]);
    const after = board([
      card({ column: 'done' }),
      other({ column: 'doing', lockedBy: 'bbbb2222', lastEntry: entry('2026-12-03T120000Z', 'bbbb2222', 'note') }),
    ]);
    expectActivity({ cardName: 'app-001-x' });
    expect(onBoardState(before, after)).toMatchObject([{ kind: 'take', tag: 'bbbb2222' }]);
  });

  it('свой ответ в чате: молчат и чат, и возврат карточки из blocked/', () => {
    const before = board([card({ column: 'blocked', lockedBy: 'aaaa1111' })], { questions: [QUESTION] });
    const after = board(
      [card({ column: 'todo', answered: true, lastEntry: entry('2026-12-03T120000Z', 'owner', 'answer') })],
      { questions: [ANSWERED] },
    );
    onBoardState(board(), before); // лента уже знает, к какой карточке этот чат
    expectActivity({ threadDir: DIR });
    expect(onBoardState(before, after)).toEqual([]);
  });

  it('переименованная своим действием карточка не становится «новой»', () => {
    const before = board([card()]);
    const after = board([card({ name: 'site-001-x', project: 'site' })]);
    onBoardState(board(), before);
    expectActivity({ cardId: '001-x' });
    expect(onBoardState(before, after)).toEqual([]);
  });

  it('память о своём действии живёт шесть секунд', () => {
    const before = board([card()]);
    const after = board([card({ column: 'done' })]);
    onBoardState(board(), before);
    expectActivity({ cardName: 'app-001-x' });
    vi.advanceTimersByTime(7000);
    expect(onBoardState(before, after)).toMatchObject([{ kind: 'move' }]);
  });
});

describe('лента событий: уведомления и время (карточка 060)', () => {
  beforeEach(() => {
    resetActivity();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
    tickActivity(); // часы ленты — по поддельному времени
  });
  afterEach(() => {
    vi.useRealTimers();
    resetActivity();
    document.body.innerHTML = '';
    modals.splice(0);
    state.value = null;
    activeThread.value = null;
    chatOpen.value = false;
    setLocale('en');
  });

  it('новые сверху, не больше MAX_ITEMS; отжившие уходят тиком', () => {
    for (let i = 0; i < MAX_ITEMS + 3; i++) pushItem(`событие ${i}`);
    expect(activity.value).toHaveLength(MAX_ITEMS);
    expect(activity.value[0]?.text).toBe(`событие ${MAX_ITEMS + 2}`);
    vi.advanceTimersByTime(TTL_MS + 500);
    tickActivity();
    expect(activity.value).toHaveLength(0);
  });

  it('hover останавливает время: после паузы уведомление живёт остаток срока', () => {
    pushItem('одно');
    vi.advanceTimersByTime(4000);
    tickActivity();
    pauseActivity();
    vi.advanceTimersByTime(60000);
    tickActivity();
    expect(activity.value).toHaveLength(1);
    resumeActivity();
    vi.advanceTimersByTime(TTL_MS - 4000 - 1000);
    tickActivity();
    expect(activity.value).toHaveLength(1);
    vi.advanceTimersByTime(1500);
    tickActivity();
    expect(activity.value).toHaveLength(0);
  });

  /** Лента читает две проекции подряд (первая — база) и показывает уведомления: новые сверху. */
  async function feed(prev: BoardState, next: BoardState): Promise<string[]> {
    resetActivity();
    state.value = null;
    const wrapper = mount(ActivityHost, { attachTo: document.body });
    await flushPromises();
    state.value = prev;
    await flushPromises();
    state.value = next;
    await flushPromises();
    const texts = [...document.querySelectorAll('.activity-text')].map((el) => el.textContent?.trim() ?? '');
    wrapper.unmount();
    return texts;
  }

  it('свёрнуто: последнее уведомление и счётчик; при hover раскрывается стопка', async () => {
    pushItem('первое');
    pushItem('второе');
    pushItem('третье');
    const wrapper = mount(ActivityHost, { attachTo: document.body });
    const items = () => wrapper.findAll('.activity-item');
    expect(items().map((x) => x.find('.activity-text').text())).toEqual(['третье', 'второе', 'первое']);
    expect(items()[0]?.find('.activity-more').text()).toBe('+2 more');
    expect(items()[1]?.find('.activity-more').exists()).toBe(false);
    expect(items()[0]?.attributes('style') ?? '').not.toContain('display: none');
    expect(items()[1]?.attributes('style')).toContain('display: none');
    expect(wrapper.find('.activity-more').text()).toBe('+2 more');
    await wrapper.find('.activity').trigger('mouseenter');
    expect(items()[1]?.attributes('style') ?? '').not.toContain('display: none');
    expect(wrapper.find('.activity-more').exists()).toBe(false);
    await wrapper.find('.activity').trigger('mouseleave');
    expect(items()[1]?.attributes('style')).toContain('display: none');
    wrapper.unmount();
  });

  it('новый опрос ложится поверх старой стопки; события одного опроса — по порядку чтения', async () => {
    const base = board([card(), other()]);
    const step1 = board([card({ column: 'doing', lockedBy: 'aaaa1111' }), other()]);
    const step2 = board([card({ column: 'doing', lockedBy: 'aaaa1111' }), other({ column: 'backlog' })]);
    state.value = null;
    const wrapper = mount(ActivityHost, { attachTo: document.body });
    await flushPromises();
    state.value = base;
    await flushPromises();
    state.value = step1;
    await flushPromises();
    expect(wrapper.findAll('.activity-text').map((x) => x.text())).toEqual(['Agent aaaa1111 took «Задача»']);
    state.value = step2;
    await flushPromises();
    expect(wrapper.findAll('.activity-text').map((x) => x.text())).toEqual([
      '«Другая»: todo → backlog',
      'Agent aaaa1111 took «Задача»',
    ]);
    pushItems([{ text: 'a' }, { text: 'b' }]);
    expect(activity.value.map((x) => x.text).slice(0, 3)).toEqual(['a', 'b', '«Другая»: todo → backlog']);
    wrapper.unmount();
  });

  it('тексты: кто и что сделал — по-английски и по-русски', async () => {
    const before = board([card(), other()], { questions: [QUESTION] });
    const after = board(
      [
        card({ column: 'doing', lockedBy: 'aaaa1111' }),
        other({ column: 'review', lastEntry: entry('2026-12-03T120000Z', 'bbbb2222', 'review') }),
      ],
      {
        questions: [thread([...QUESTION.messages, { ...message('agent', 'aaaa1111', 'Делаю'), time: 1 }])],
      },
    );
    expect(await feed(before, after)).toEqual([
      'Agent aaaa1111 wrote in «Задача»',
      'Agent aaaa1111 took «Задача»',
      'Agent bbbb2222 sent «Другая» to review',
    ]);
    setLocale('ru');
    expect(await feed(before, after)).toEqual([
      'Агент aaaa1111 написал в «Задача»',
      'Агент aaaa1111 взял «Задача»',
      'Агент bbbb2222 отдал «Другая» на ревью',
    ]);
    expect(
      await feed(
        board([card({ column: 'review' })]),
        board([card({ column: 'done', lastEntry: entry('2026-12-03T120100Z', 'cccc3333', 'review') })]),
      ),
    ).toEqual(['Агент cccc3333 принял «Задача»']);
    expect(
      await feed(
        board(),
        board({
          questions: [
            thread([message('agent', 'aaaa1111', 'Общий')], { card: '', dir: '2026-11-23T100000Z-aaaa1111---q' }),
          ],
        }),
      ),
    ).toEqual(['Агент aaaa1111 задал общий вопрос']);
    expect(
      await feed(
        board(),
        board([
          card(),
          other(),
          card({ id: '003-z', name: 'app-003-z', slug: 'z' }),
          other({ id: '004-w', name: 'app-004-w', slug: 'w' }),
          card({ id: '005-v', name: 'app-005-v', slug: 'v' }),
          other({ id: '006-u', name: 'app-006-u', slug: 'u' }),
          card({ id: '007-t', name: 'app-007-t', slug: 't' }),
        ]),
      ),
    ).toEqual(['Изменений на доске: 7']);
  });

  it('клик по уведомлению открывает карточку или чат; без цели уведомление — не кнопка', async () => {
    state.value = board([card()], { questions: [QUESTION] });
    await flushPromises();
    const wrapper = mount(ActivityHost, { attachTo: document.body });
    pushItem('про карточку', { cardName: 'app-001-x' });
    pushItem('про чат', { threadDir: DIR });
    pushItem('без цели');
    await flushPromises();
    const items = wrapper.findAll('.activity-item');
    expect(items.map((x) => x.element.tagName)).toEqual(['DIV', 'BUTTON', 'BUTTON']);
    await items[2]?.trigger('click');
    expect(modals[0]?.props).toEqual({ name: 'app-001-x' });
    await items[1]?.trigger('click');
    expect(activeThread.value).toBe(DIR);
    expect(chatOpen.value).toBe(true);
    wrapper.unmount();
  });
});
