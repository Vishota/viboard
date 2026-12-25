import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type {
  AccessState,
  ArchivedCard,
  ArchivedThread,
  BoardState,
  CardSummary,
  Message,
  Thread,
} from '../../src/core/types.js';
import AccessModal from '../../ui/src/components/AccessModal.vue';
import App from '../../ui/src/App.vue';
import ArchiveModal from '../../ui/src/components/ArchiveModal.vue';
import AuthGate from '../../ui/src/components/AuthGate.vue';
import HelpModal from '../../ui/src/components/HelpModal.vue';
import BoardColumn from '../../ui/src/components/BoardColumn.vue';
import PairGate from '../../ui/src/components/PairGate.vue';
import CardModal from '../../ui/src/components/CardModal.vue';
import ChatPanel from '../../ui/src/components/ChatPanel.vue';
import BoardView from '../../ui/src/components/BoardView.vue';
import FilterBar from '../../ui/src/components/FilterBar.vue';
import SyncPanel from '../../ui/src/components/SyncPanel.vue';
import ThreadView from '../../ui/src/components/ThreadView.vue';
import { MODAL_ID, modals, toasts } from '../../ui/src/modal';
import {
  activeThread,
  authKind,
  bodyHits,
  cardMatches,
  filterActive,
  filters,
  resetFilters,
  chatOpen,
  locked,
  state,
  stopPolling,
  sync,
} from '../../ui/src/store';
import { api } from '../../ui/src/api';
import { locale, setLocale, t } from '../../ui/src/i18n';

const T = Date.parse('2026-11-23T10:00:00Z');

const agent = (body: string, time = T): Message => ({
  side: 'agent',
  session: 'aaaa1111',
  time,
  body,
  attachment: null,
  to: [],
});

const owner = (body: string, time = T + 1000): Message => ({
  side: 'user',
  session: 'owner',
  time,
  body,
  attachment: null,
  to: [],
});

const thread = (messages: Message[]): Thread => ({
  dir: '2026-11-23T100000Z-aaaa1111-001-x-q',
  card: '001-x',
  created: '2026-11-23T100000Z',
  answered: messages.some((m) => m.side === 'user'),
  lastFrom: messages.at(-1)?.side ?? 'agent',
  messages,
});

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

const board = (cards: CardSummary[] = []): BoardState => ({
  root: 'C:/boards/demo',
  board: { path: 'C:/boards/demo', source: 'default', defaultPath: 'C:/boards/demo', isDefault: true, exists: true },
  version: '0.1.0',
  columns: ['backlog', 'todo', 'doing', 'blocked', 'review', 'done'],
  cards,
  projects: [{ id: 'app', name: 'Приложение', path: 'C:/proj/app' }],
  questions: [],
  archive: { cards: [], threads: [] },
  prompts: { board: 'b', executor: 'e', reviewer: 'r', manager: 'm' },
  labels: ['agent'],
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
});

/** Сервер на заглушке: состояние доски и «успех» на любую запись. */
function stubServer(
  snapshot: () => BoardState,
  status = 200,
): Mock<(url: string, init?: RequestInit) => Promise<object>> {
  const fetchMock = vi.fn((_url: string, _init?: RequestInit): Promise<object> => {
    if (_url === '/api/state') {
      return Promise.resolve(
        status === 200
          ? { ok: true, status, text: () => Promise.resolve(JSON.stringify(snapshot())) }
          : { ok: false, status, text: () => Promise.resolve('') },
      );
    }
    return Promise.resolve({ ok: true, status, json: () => Promise.resolve({ file: 'x' }) });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  stopPolling();
  vi.unstubAllGlobals();
  vi.useRealTimers(); // тест мог остановиться на поддельных интервалах
  state.value = null;
  locked.value = false; // без доступа не показываются окна доски — состояние не переживает тест
  authKind.value = 'password';
  chatOpen.value = false;
  activeThread.value = null;
  modals.splice(0);
  window.history.replaceState(null, '/', '/'); // адрес переживает тест и открывал бы окно в следующем
});

describe('тред чата', () => {
  it('черновик и фокус в поле переживают пришедшее сообщение агента', async () => {
    stubServer(() => board());
    const wrapper = mount(ThreadView, { props: { thread: thread([agent('Вопрос')]) }, attachTo: document.body });
    const field = wrapper.find('textarea');
    await field.setValue('почти дописал');

    await wrapper.setProps({ thread: thread([agent('Вопрос'), agent('Подождите ответа', T + 5000)]) });

    expect(wrapper.findAll('.msg')).toHaveLength(2);
    expect(field.element.value).toBe('почти дописал');
    expect(document.activeElement).toBe(field.element);
    wrapper.unmount();
  });

  it('варианты первого сообщения — кнопки; из пузыря раздел убран; после ответа кнопок нет', () => {
    const first = 'Какая база?\n\n## Options\n\n- 16px — рекомендую\n- 18px';
    const open = mount(ThreadView, { props: { thread: thread([agent(first)]) }, attachTo: document.body });
    expect(open.findAll('.variants button').map((b) => b.text())).toEqual(['16px — рекомендую', '18px']);
    expect(open.find('.msg.agent').text()).not.toContain('## Options');
    expect(open.find('.msg.agent').text()).toContain('Какая база?');
    open.unmount();

    const answered = mount(ThreadView, {
      props: { thread: thread([agent(first), owner('16px')]) },
      attachTo: document.body,
    });

    expect(answered.findAll('.variants')).toHaveLength(0);
    answered.unmount();
  });

  it('разметка варианта не попадает на кнопку: «**A.** путь» читается как «A. путь» (найдено вживую, карточка 057)', () => {
    const first = 'A или B?\n\n## Options\n\n- **A.** Первый путь\n- **B.** Второй путь';
    const open = mount(ThreadView, { props: { thread: thread([agent(first)]) }, attachTo: document.body });
    expect(open.findAll('.variants button').map((b) => b.text())).toEqual(['A. Первый путь', 'B. Второй путь']);
    open.unmount();
  });

  it('Enter отправляет и очищает поле, Shift+Enter — перенос строки', async () => {
    const fetchMock = stubServer(() => board());
    const wrapper = mount(ThreadView, { props: { thread: thread([agent('Вопрос')]) }, attachTo: document.body });
    const field = wrapper.find('textarea');

    await field.setValue('первая');
    await field.trigger('keydown', { key: 'Enter', shiftKey: true });
    expect(fetchMock).not.toHaveBeenCalled();

    await field.setValue('первая\nвторая');
    await field.trigger('keydown', { key: 'Enter' });
    await flushPromises();

    const sent = fetchMock.mock.calls.find((c) => c[0] === '/api/chat');
    expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/chat')).toHaveLength(1);
    expect(sent?.[0]).toBe('/api/chat');
    const body: unknown = sent?.[1]?.body;
    expect(typeof body).toBe('string');
    expect(typeof body === 'string' ? JSON.parse(body) : null).toEqual({
      q: '2026-11-23T100000Z-aaaa1111-001-x-q',
      text: 'первая\nвторая',
    });
    expect(field.element.value).toBe('');
    wrapper.unmount();
  });

  it('поле растёт по тексту до всей высоты панели чата — не до 140 пикселей; окно изменилось — пересчёт (карточка 279)', async () => {
    stubServer(() => board());
    const wrapper = mount(ThreadView, { props: { thread: thread([agent('Вопрос')]) }, attachTo: document.body });
    const area = wrapper.find('textarea');
    const field = area.element as HTMLTextAreaElement;
    const panel = field.closest<HTMLElement>('.chat-thread');
    if (!panel) throw new Error('нет панели чата');
    // раскладки в happy-dom нет: высота панели и высота текста — заданные
    const style = document.createElement('style');
    style.textContent = '.msgs { min-height: 96px; }'; // сообщения уступают место, но не ниже этого
    document.head.append(style);
    const layout = (panelHeight: number, textHeight: number): void => {
      Object.defineProperty(panel, 'clientHeight', { value: panelHeight, configurable: true });
      Object.defineProperty(field, 'scrollHeight', { value: textHeight, configurable: true });
    };
    const grown = async (panelHeight: number, textHeight: number): Promise<string> => {
      layout(panelHeight, textHeight);
      await area.trigger('input');
      return field.style.height;
    };

    expect(await grown(600, 900)).toBe('504px'); // длинный текст — всё, кроме минимума сообщений (600 − 96)
    expect(await grown(600, 90)).toBe('90px'); // короткий — по тексту
    expect(await grown(100, 900)).toBe('38px'); // низкая панель: сообщения съели место — одна строка
    expect(await grown(20, 900)).toBe('38px'); // совсем нет места — тоже

    layout(300, 900); // окно изменилось: текст перелёг по-новому — поле пересчитано
    window.dispatchEvent(new Event('resize'));
    expect(field.style.height).toBe('204px');

    const off = vi.spyOn(window, 'removeEventListener');
    wrapper.unmount();
    expect(off.mock.calls.some((call) => call[0] === 'resize')).toBe(true); // слушатель снят
    off.mockRestore();
    style.remove();
  });

  it('ссылка «восстановить черновик» уходит при вводе — поле занимает и её место (найдено вживую, карточка 279)', async () => {
    stubServer(() => board());
    const dir = '2026-11-23T100000Z-aaaa1111-001-x-draft-279';
    const props = { thread: { ...thread([agent('Вопрос')]), dir } };
    const first = mount(ThreadView, { props, attachTo: document.body });
    await first.find('textarea').setValue('набранное раньше');
    first.unmount();
    document.body.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = '.msgs { min-height: 96px; }';
    document.head.append(style);
    const second = mount(ThreadView, { props, attachTo: document.body });
    const area = second.find('textarea');
    const field = area.element as HTMLTextAreaElement;
    const panel = field.closest<HTMLElement>('.chat-thread');
    const link = document.querySelector<HTMLElement>('.draft-restore');
    if (!panel || !link) throw new Error('нет ссылки «восстановить черновик»');
    // раскладки в happy-dom нет: размеры — заданные; ссылка выше поля занимает 25
    Object.defineProperty(panel, 'clientHeight', { value: 600, configurable: true });
    Object.defineProperty(field, 'scrollHeight', { value: 900, configurable: true });
    Object.defineProperty(link, 'offsetHeight', { value: 25, configurable: true });

    await area.setValue('длинный текст');
    await flushPromises(); // ссылка ушла после перерисовки — высота пересчитана без неё
    expect(field.style.height).toBe('504px'); // 600 − 96, а не 479

    await area.setValue('');
    second.unmount();
    style.remove();
  });

  it('текст агента показывается разметкой, владельца — как написан; вложения — картинки и ссылки', () => {
    const file: Message = {
      side: 'user',
      session: 'owner',
      time: T + 2000,
      body: 'данные.json',
      attachment: '2026-11-23T100002Z-owner-att-данные.json',
      to: [],
    };
    const wrapper = mount(ThreadView, {
      props: { thread: thread([agent('**Готово**, но `x` сломан'), owner('<b>как есть</b>'), file]) },
    });
    expect(wrapper.find('.msg.agent strong').text()).toBe('Готово');
    expect(wrapper.find('.msg.agent code').text()).toBe('x');
    expect(wrapper.find('.msg.user').text()).toBe('<b>как есть</b>');
    const link = wrapper.find('.msg.user a');
    expect(link.attributes('href')).toBe(
      '/api/chat-asset?q=2026-11-23T100000Z-aaaa1111-001-x-q&f=2026-11-23T100002Z-owner-att-%D0%B4%D0%B0%D0%BD%D0%BD%D1%8B%D0%B5.json',
    );
    expect(link.text()).toContain('данные.json');
    wrapper.unmount();

    const picture = mount(ThreadView, {
      props: {
        thread: thread([
          {
            side: 'agent',
            session: 'aaaa1111',
            time: T + 3000,
            body: 'скрин.png',
            attachment: '2026-11-23T100003Z-aaaa1111-att-скрин.png',
            to: [],
          },
        ]),
      },
    });
    expect(picture.find('.msg.agent img').attributes('alt')).toBe('скрин.png');
    picture.unmount();
  });
});

describe('доска', () => {
  it('колонки — имена файловой системы; занятая карточка не перетаскивается и показывает лок', () => {
    state.value = board([
      card(),
      card({ id: '002-y', name: 'app-002-y', title: 'Срочная', priority: 1, column: 'doing', lockedBy: 'aaaa1111' }),
    ]);
    const wrapper = mount(BoardView);
    const columns = wrapper.findAll('.column');
    expect(columns.map((c) => c.find('h2').text())).toEqual(['backlog', 'todo', 'doing', 'blocked', 'review', 'done']);
    expect(columns[1]?.text()).toContain('Задача');
    expect(columns[1]?.find('.card').attributes('draggable')).toBe('true');
    const busy = columns[2]?.find('.card');
    expect(busy?.attributes('draggable')).toBe('false');
    expect(busy?.text()).toContain('lock-aaaa1111');
    expect(busy?.text()).toContain('P1');
    expect(busy?.text()).toContain('Приложение');
  });
});

describe('приложение', () => {
  it('сервер требует пароль — показан вход; после входа — доска', async () => {
    stubServer(() => board([card()]), 401);
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.find('input[type="password"]').exists()).toBe(true);
    expect(wrapper.find('.board').exists()).toBe(false);

    stubServer(() => board([card()]));
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('.board').exists()).toBe(true);
    expect(wrapper.find('input[type="password"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('кнопка «Чат» открывает панель; счётчик считает треды, где последнее сообщение от агента', async () => {
    const withThreads = board();
    withThreads.questions = [thread([agent('Жду ответа')]), thread([agent('Спрошено'), owner('Ответ')])];
    withThreads.questions[1] = {
      ...withThreads.questions[1]!,
      dir: '2026-11-23T110000Z-aaaa1111-002-y-q',
      card: '002-y',
      created: '2026-11-23T110000Z',
    };
    stubServer(() => withThreads);
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    const chatButton = wrapper.findAll('header button').find((b) => b.text().startsWith('Chat'));
    expect(chatButton?.text()).toBe('Chat1');
    await chatButton?.trigger('click');
    expect(wrapper.find('.chat').classes()).toContain('open');
    expect(wrapper.findAll('.thread-row')).toHaveLength(3); // общий чат — первой строкой (карточка 231)
    expect(wrapper.findAll('.thread-row .unread')).toHaveLength(1);
    wrapper.unmount();
  });
});

describe('поиск и фильтры (карточка 044)', () => {
  afterEach(() => resetFilters());

  it('текст, проект, приоритет и состояние сужают список; сброс возвращает всё', () => {
    state.value = board([
      card(),
      card({
        id: '002-y',
        name: 'app-002-y',
        title: 'Urgent fix',
        priority: 1,
        column: 'doing',
        lockedBy: 'aaaa1111',
      }),
      card({ id: '003-z', name: 'other-003-z', project: 'other', title: 'Elsewhere', priority: 5 }),
    ]);
    expect(state.value.cards.filter(cardMatches)).toHaveLength(3);

    filters.query = 'urgent';
    expect(state.value.cards.filter(cardMatches).map((c) => c.id)).toEqual(['002-y']);

    resetFilters();
    filters.project = 'app';
    expect(state.value.cards.filter(cardMatches)).toHaveLength(2);

    resetFilters();
    filters.priorities = [1];
    expect(state.value.cards.filter(cardMatches).map((c) => c.id)).toEqual(['002-y']);

    resetFilters();
    filters.locked = true;
    expect(state.value.cards.filter(cardMatches).map((c) => c.id)).toEqual(['002-y']);
    filters.locked = false;

    state.value.questions = [thread([agent('Waiting')])];
    resetFilters();
    filters.waiting = true;
    expect(state.value.cards.filter(cardMatches).map((c) => c.id)).toEqual(['001-x']);

    resetFilters();
    expect(filterActive.value).toBe(false);
  });

  it('строка фильтров показывает счётчик и очищается', async () => {
    state.value = board([card()]);
    const wrapper = mount(FilterBar, { attachTo: document.body });
    await wrapper.find('input[name="search"]').setValue('nothing-here');
    expect(wrapper.find('.filter-count').text()).toBe('0 of 1 cards');
    await wrapper.find('button[title="Clear filters"]').trigger('click');
    expect(filters.query).toBe('');
    expect(wrapper.find('.filter-count').exists()).toBe(false);
    wrapper.unmount();
  });

  it('кнопка удаления — только у пустой колонки, а не у отфильтрованной до нуля (найдено проверяющим)', async () => {
    state.value = board([card()]);
    const wrapper = mount(BoardColumn, { props: { column: 'todo' }, attachTo: document.body });
    await flushPromises();
    expect(wrapper.find('.column-count').text()).toBe('1');
    expect(wrapper.find('.column-remove').exists()).toBe(false);

    filters.project = 'other'; // карточка спрятана фильтром, в колонке она остаётся
    await flushPromises();
    expect(wrapper.find('.column-count').text()).toBe('0/1');
    expect(wrapper.find('.column-remove').exists()).toBe(false);
    expect(wrapper.find('.empty').text()).toBe('no matches');

    resetFilters();
    filters.project = 'app';
    await flushPromises();
    expect(wrapper.find('.column-count').text()).toBe('1');
    wrapper.unmount();

    const empty = mount(BoardColumn, { props: { column: 'done' }, attachTo: document.body });
    await flushPromises();
    expect(empty.find('.column-remove').exists()).toBe(true);
    empty.unmount();
    document.body.innerHTML = '';
  });

  it('без доски (пароль, нет соединения) полосы фильтров нет', async () => {
    stubServer(() => board(), 401);
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    expect(document.querySelectorAll('input[name="search"]')).toHaveLength(0);
    expect(wrapper.text()).not.toContain('All projects');
    wrapper.unmount();
  });

  it('поздний ответ поиска не затирает актуальный; при смене запроса прежние совпадения сбрасываются (найдено проверяющим)', async () => {
    state.value = board([card({ id: '001-the' }), card({ id: '002-zz', name: 'app-002-zz' })]);
    let finishFirst: (value: object) => void = () => undefined;
    const answers: Record<string, string[]> = { the: ['app-001-the'], zz: ['app-002-zz'] };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string): Promise<object> => {
        if (url === '/api/state')
          return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(state.value)) });
        const q = decodeURIComponent(url.split('q=')[1] ?? '');
        if (q === 'the') return new Promise<object>((resolve) => (finishFirst = resolve));
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ names: answers[q] ?? [] }) });
      }),
    );

    filters.query = 'the';
    await new Promise((r) => setTimeout(r, 260));
    expect(bodyHits.value.size).toBe(0); // ответ ещё не пришёл — совпадений нет
    filters.query = 'zz';
    expect(bodyHits.value.size).toBe(0); // под новым запросом не висят прежние совпадения
    await new Promise((r) => setTimeout(r, 260));
    expect([...bodyHits.value]).toEqual(['app-002-zz']);
    finishFirst({ ok: true, status: 200, json: () => Promise.resolve({ names: ['app-001-the'] }) });
    await new Promise((r) => setTimeout(r, 20));
    expect([...bodyHits.value]).toEqual(['app-002-zz']);
  });
});

describe('локализация интерфейса (карточка 048)', () => {
  it('<html lang> равен языку интерфейса с первого кадра; подсказки путей не портят обратные слэши (найдено проверяющим)', async () => {
    expect(document.documentElement.lang).toBe(locale.value);
    setLocale('ru');
    expect(document.documentElement.lang).toBe('ru');
    setLocale('en');
    expect(document.documentElement.lang).toBe('en');
    // сервер — заглушка с нужным состоянием: без неё тест ходил в сеть и зависел от того, что осталось от прошлых тестов
    stubServer(() => ({ ...board(), board: { ...board().board, isDefault: false, defaultPath: 'C:/boards/other' } }));
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    // карточка 181: окно «Доска» стало «Настройками» — здесь же автозапуск
    const settingsButton = wrapper.findAll('button').find((b) => b.text() === 'Settings');
    void settingsButton?.trigger('click');
    await flushPromises();
    await flushPromises();
    const input = document.body.querySelector<HTMLInputElement>('.modal input[name="board-path"]');
    expect(input?.placeholder).toBe('C:\\boards\\my-board');
    expect(document.body.textContent).toContain('Use this board as the default');
    expect(document.body.querySelector('.modal h3')?.textContent).toBe('Settings');
    // заглушка на /api/autostart отвечает не состоянием — окно честно показывает «недоступно»
    expect(document.body.textContent).toContain('Available in the desktop app.');
    const autostartBox = [...document.body.querySelectorAll<HTMLInputElement>('.modal label')]
      .find((l) => l.textContent?.includes('Open viboard'))
      ?.querySelector('input');
    expect(autostartBox?.disabled).toBe(true);
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('«Настройки»: переключатель автозапуска показывает состояние системы и шлёт изменение (карточка 181)', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn((url: string, init?: RequestInit): Promise<object> => {
      if (url === '/api/state') {
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(board())) });
      }
      const text = typeof init?.body === 'string' ? init.body : '';
      if (url === '/api/autostart') calls.push(`${init?.method ?? 'GET'} ${url} ${text}`); // Telegram окно спрашивает тоже
      // система «выключена», пока окно не включит её само
      const on = init?.method === 'POST' && (JSON.parse(text) as { on?: boolean }).on === true;
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ available: true, on }) });
    });
    vi.stubGlobal('fetch', fetchMock);
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    void wrapper
      .findAll('button')
      .find((b) => b.text() === 'Settings')
      ?.trigger('click');
    await flushPromises();
    await flushPromises();
    const box = (): HTMLInputElement | null =>
      [...document.body.querySelectorAll<HTMLInputElement>('.modal label')]
        .find((l) => l.textContent?.includes('Open viboard when I sign in'))
        ?.querySelector('input[type="checkbox"]') ?? null;
    expect(calls).toEqual(['GET /api/autostart ']);
    expect(box()?.checked).toBe(false);
    expect(box()?.disabled).toBe(false);
    expect(document.body.textContent).not.toContain('Available in the desktop app');
    const toggle = box();
    if (!toggle) throw new Error('the autostart switch is not rendered');
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    await flushPromises();
    expect(calls).toEqual(['GET /api/autostart ', 'POST /api/autostart {"on":true}']);
    expect(box()?.checked).toBe(true);
    expect(wrapper.find('.modal h3').text()).toBe('Settings');
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('«Настройки»: Telegram — переключатель шлёт изменение; не ушло — ошибка видна; токен уходит один раз, поле пустеет (карточка 186)', async () => {
    const calls: string[] = [];
    let on = false;
    let refuse = true; // visendx не отправил проверочную строку — сервер отказывает
    let serverError: string | null = null; // ошибка наблюдателя — состояние сервера
    const fetchMock = vi.fn((url: string, init?: RequestInit): Promise<object> => {
      if (url === '/api/state') {
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(board())) });
      }
      const text = typeof init?.body === 'string' ? init.body : '';
      if (url.startsWith('/api/telegram')) calls.push(`${init?.method ?? 'GET'} ${url} ${text}`); // автозапуск окно спрашивает тоже
      if (url === '/api/telegram' && init?.method === 'POST') {
        if (refuse) {
          return Promise.resolve({
            ok: false,
            status: 400,
            json: () => Promise.resolve({ error: 'bot token rejected' }),
          });
        }
        on = (JSON.parse(text) as { on?: boolean }).on === true;
      }
      if (url === '/api/telegram/token') {
        // visendx требует числовой chat id
        if ((JSON.parse(text) as { chatId?: string }).chatId !== '4242') {
          return Promise.resolve({
            ok: false,
            status: 400,
            json: () => Promise.resolve({ error: 'the chat id must be numeric' }),
          });
        }
        on = true;
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ on, lastError: serverError }) });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); // окно сверяется с сервером по интервалу
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    void wrapper
      .findAll('button')
      .find((b) => b.text() === 'Settings')
      ?.trigger('click');
    await flushPromises();
    await flushPromises();
    const box = (): HTMLInputElement | null =>
      [...document.body.querySelectorAll<HTMLInputElement>('.modal label')]
        .find((l) => l.textContent?.includes('Send new agent messages from the chats to Telegram'))
        ?.querySelector('input[type="checkbox"]') ?? null;
    const flip = async (): Promise<void> => {
      const toggle = box();
      if (!toggle) throw new Error('the Telegram switch is not rendered');
      toggle.checked = true;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
      await flushPromises();
    };
    expect(calls).toEqual(['GET /api/telegram ']);
    expect(box()?.checked).toBe(false);
    expect(document.body.textContent).toContain('Goes through the visendx command. viboard does not store the token');
    // включение не прошло: сервер отказал — переключатель остаётся выключенным, причина видна
    await flip();
    expect(calls).toEqual(['GET /api/telegram ', 'POST /api/telegram {"on":true}']);
    expect(box()?.checked).toBe(false);
    expect(document.body.textContent).toContain('Not sent: bot token rejected'); // причина — у переключателя…
    expect(document.body.querySelector('.modal .form-error')).toBeNull(); // …а не внизу окна
    // visendx заработал — включение проходит
    refuse = false;
    await flip();
    expect(calls).toHaveLength(3);
    expect(box()?.checked).toBe(true);
    // токен: уходит телом запроса вместе с chat id, поле пустеет сразу
    const token = document.body.querySelector<HTMLInputElement>('.modal input[name="telegram-token"]');
    const chat = document.body.querySelector<HTMLInputElement>('.modal input[name="telegram-chat"]');
    const form = token?.closest('form');
    if (!token || !chat || !form) throw new Error('the token form is not rendered');
    expect(token.type).toBe('password');
    const pass = async (chatId: string): Promise<void> => {
      token.value = '000:fake'; // поле пустеет после каждой передачи — токен вводится заново
      token.dispatchEvent(new Event('input', { bubbles: true }));
      chat.value = chatId;
      chat.dispatchEvent(new Event('input', { bubbles: true }));
      await flushPromises();
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flushPromises();
    };
    // visendx отказал (chat id должен быть числом): причина — под формой, поле токена уже пусто
    await pass('@owner');
    expect(calls.at(-1)).toBe('POST /api/telegram/token {"token":"000:fake","chatId":"@owner"}');
    expect(token.value).toBe('');
    expect(document.body.querySelector('.modal .form-error')?.textContent).toBe(
      'Not passed: the chat id must be numeric',
    );
    await pass('4242');
    expect(calls.at(-1)).toBe('POST /api/telegram/token {"token":"000:fake","chatId":"4242"}');
    expect(document.body.querySelector('.modal .form-error')).toBeNull();
    expect(document.body.textContent).toContain('The token is passed to visendx.');
    // ошибка наблюдателя приходит с сервера и там же гаснет — открытое окно сверяется каждые 5 секунд
    serverError = 'connect ECONNREFUSED';
    vi.advanceTimersByTime(5000);
    await flushPromises();
    expect(calls.at(-1)).toBe('GET /api/telegram ');
    expect(document.body.textContent).toContain('Not sent: connect ECONNREFUSED');
    serverError = null;
    vi.advanceTimersByTime(5000);
    await flushPromises();
    expect(document.body.textContent).not.toContain('Not sent:');
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  afterEach(() => setLocale('en'));

  it('переключатель меняет только представление; имена колонок и файлов не переводятся', async () => {
    stubServer(() => board([card()]));
    state.value = board([card()]);
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.find('header .btn').text()).toBe('+ Task');
    expect(wrapper.findAll('.locale-item').map((b) => b.text())).toEqual(['Ru', 'En']);

    await wrapper.findAll('.locale-item')[0]?.trigger('click');
    expect(wrapper.find('header .btn').text()).toBe('+ Задача');
    expect(wrapper.find('.column h2').text()).toBe('backlog'); // имя каталога
    expect(wrapper.find('.filter-project option').text()).toBe('Все проекты');
    expect(state.value.cards[0]?.name).toBe('app-001-x'); // данные не тронуты
    expect(t('Board moved to {path}', { path: 'C:/b' })).toBe('Доска перенесена в C:/b');
    wrapper.unmount();
  });

  it('подписи фильтров переводятся (вживую: «In progress» оставался английским)', async () => {
    setLocale('ru');
    const wrapper = mount(FilterBar, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.text()).toContain('В работе');
    expect(wrapper.text()).toContain('Ждёт ответа');
    expect(wrapper.text()).not.toMatch(/In progress|Waiting for you/);
    wrapper.unmount();
  });
  it('справка показывается при первом входе и больше не показывается', async () => {
    localStorage.removeItem('viboard.onboarded');
    stubServer(() => board([card()]));
    const first = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(first.find('[role="dialog"] h3').text()).toBe('How viboard works');
    expect(first.findAll('.help-steps li')).toHaveLength(3);
    first.unmount();
    window.history.replaceState(null, '/', '/'); // открытая справка осталась в адресе

    const second = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(second.find('[role="dialog"]').exists()).toBe(false);
    second.unmount();
  });
});

describe('синхронизация с git (карточка 049)', () => {
  const conflicted = (): BoardState => ({
    ...board(),
    sync: {
      available: true,
      reason: null,
      remote: 'https://github.com/you/board.git',
      branch: 'main',
      autoPull: true,
      autoPush: true,
      state: 'conflict',
      pending: 1,
      message: 'same files changed on two devices',
    },
  });

  it('конфликт виден в шапке без открытия окна Board; окно предлагает промпт для агента — на языке интерфейса', async () => {
    stubServer(conflicted);
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    expect(wrapper.text()).toContain('Sync conflict');
    const headerButton = wrapper.findAll('button').find((b) => b.text() === 'Sync conflict');
    void headerButton?.trigger('click');
    await flushPromises();
    const panel = document.body.querySelector('.sync-conflict');
    expect(panel?.textContent).toContain('same files changed on two devices');
    expect(panel?.textContent).toContain('Copy prompt for the agent');
    expect(document.body.textContent).toContain('Conflict · 1');
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('тост говорит правду: конфликт остался — не «синхронизировано» (найдено вживую)', async () => {
    state.value = conflicted();
    const syncMock = vi.fn((_url: string, _init?: RequestInit): Promise<object> =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(conflicted().sync) }),
    );
    vi.stubGlobal('fetch', syncMock);
    const wrapper = mount(SyncPanel, { attachTo: document.body });
    await flushPromises();
    const now = wrapper.findAll('button').find((b) => b.text() === 'Sync now');
    void now?.trigger('click');
    await flushPromises();
    expect(toasts.value.map((item) => [item.text, item.kind])).toContainEqual(['The conflict is still there', 'error']);
    expect(toasts.value.some((item) => item.text === 'Synced')).toBe(false);
    wrapper.unmount();
  });
});

describe('адрес страницы хранит открытое (карточка 072)', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('ссылка с карточкой открывает карточку; открытое окно попадает в адрес и уходит оттуда при закрытии', async () => {
    const base = stubServer(() => board([card()]));
    const one = card();
    const detail = {
      card: {
        ...one,
        board: 'C:/boards/demo',
        dir: 'C:/boards/demo/todo/app-001-x',
        meta: {},
        body: 'Постановка задачи',
        lockedAt: null,
      },
      entries: [],
      assetSizes: {},
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit): Promise<object> =>
        String(url).startsWith('/api/card')
          ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(detail) })
          : base(url, init),
      ),
    );
    window.history.replaceState(null, '', '/?card=app-001-x');
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    await flushPromises();
    expect(document.body.textContent).toContain('Задача');
    expect(window.location.search).toBe('?card=app-001-x');

    void document.querySelector<HTMLButtonElement>('.modal button')?.click();
    await flushPromises();
    expect(window.location.search).toBe('');
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('ссылка на тред открывает чат на этом треде; адрес меняется вместе с чатом', async () => {
    const dir = '2026-11-24T165125Z-41ae8240-q';
    const one = thread([agent('Thread question')]);
    const withThreads = { ...board(), questions: [{ ...one, dir, card: '' }] };
    stubServer(() => withThreads);
    window.history.replaceState(null, '', `/?thread=${dir}&chat=1`);
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    await flushPromises();
    expect(document.body.textContent).toContain('Thread question');
    expect(window.location.search).toBe(`?chat=1&thread=${dir}`);
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('?help и ?board открываются по ссылке; несколько окон — в порядке стека', async () => {
    stubServer(() => board());
    window.history.replaceState(null, '', '/?board=1&help=1');
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    await flushPromises();
    expect(document.querySelectorAll('.modal')).toHaveLength(2);
    expect(window.location.search).toBe('?board=1&help=1');
    wrapper.unmount();
    document.body.innerHTML = '';
  });
});

describe('id карточки в интерфейсе (карточка 138)', () => {
  it('id виден на карточке в колонке и в открытой карточке', async () => {
    const one = card({ id: '057-problema' });
    state.value = board([one]);
    const boardView = mount(BoardColumn, { props: { column: 'todo' }, attachTo: document.body });
    await flushPromises();
    expect(boardView.find('.card-id').text()).toBe('057-problema');
    boardView.unmount();

    const detail = {
      card: {
        ...one,
        board: 'C:/boards/demo',
        dir: 'C:/boards/demo/todo/app-001-x',
        meta: {},
        body: '',
        lockedAt: null,
      },
      entries: [],
      assetSizes: {},
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string): Promise<object> =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(url.startsWith('/api/card') ? detail : state.value),
        }),
      ),
    );
    const wrapper = mount(CardModal, { props: { name: one.name }, attachTo: document.body });
    await flushPromises();
    expect(wrapper.find('.card-id').text()).toBe('057-problema');
    wrapper.unmount();
    document.body.innerHTML = '';
  });
});

describe('чат и карточка связаны (карточка 057)', () => {
  afterEach(() => resetFilters());

  it('на карточке с ответом владельца — пометка; в списке чата у ветки виден проект карточки', async () => {
    const one = { ...card(), answered: true };
    const dir = '2026-11-25T223835Z-41ae8240-001-x-q';
    const withThreads = {
      ...board([one]),
      questions: [{ ...thread([agent('A or B?'), owner('A.')]), dir, card: one.id, lastFrom: 'user' as const }],
    };
    state.value = withThreads;
    const column = mount(BoardColumn, { props: { column: 'todo' }, attachTo: document.body });
    await flushPromises();
    expect(column.find('.chip-answered').text()).toBe('answered');
    expect(column.find('.chip-question').exists()).toBe(false); // на ответ карточка не ждёт
    column.unmount();

    // вопрос без ответа — акцент: нужно слово владельца
    state.value = { ...withThreads, questions: [{ ...withThreads.questions[0]!, card: one.id, lastFrom: 'agent' }] };
    const asked = mount(BoardColumn, { props: { column: 'todo' }, attachTo: document.body });
    await flushPromises();
    expect(asked.find('.chip-question').text()).toBe('question for you');
    asked.unmount();
    state.value = withThreads;

    chatOpen.value = true;
    const chat = mount(ChatPanel, { attachTo: document.body });
    await flushPromises();
    const row = chat.findAll('.thread-row').find((r) => r.text().includes('Задача'));
    expect(row?.find('.chip').text()).toBe('Приложение');
    chat.unmount();
    document.body.innerHTML = '';
  });
});

describe('ярлыки в интерфейсе (карточка 059)', () => {
  afterEach(() => resetFilters());

  it('ярлыки видны на карточке; фильтр по ярлыку сужает список', async () => {
    const one = card({ labels: ['agent', 'v0.2.0'] });
    state.value = {
      ...board([one, card({ id: '002-y', name: 'app-002-y', title: 'Другая', labels: [] })]),
      labels: ['agent', 'v0.2.0'],
    };
    const column = mount(BoardColumn, { props: { column: 'todo' }, attachTo: document.body });
    await flushPromises();
    expect(column.findAll('.chip-label').map((c) => c.text())).toEqual(['agent', 'v0.2.0']);
    column.unmount();

    filters.label = 'v0.2.0';
    expect(state.value.cards.filter(cardMatches).map((c) => c.id)).toEqual(['001-x']);
    const bar = mount(FilterBar, { attachTo: document.body });
    await flushPromises();
    expect(bar.findAll('select.filter-project option').map((o) => o.text())).toContain('v0.2.0');
    bar.unmount();
    document.body.innerHTML = '';
  });
});

describe('восстановление черновика (карточка 154)', () => {
  const dir = '2026-11-26T100000Z-41ae8240-001-x-q';
  const mountThread = (): ReturnType<typeof mount> =>
    mount(ThreadView, { props: { thread: { ...thread([agent('Вопрос')]), dir } }, attachTo: document.body });
  const saved = (): string | null => localStorage.getItem(`viboard.draft.${dir}`);

  afterEach(() => localStorage.clear());

  it('набранный текст сохраняется по мере ввода; после повторного открытия поле пустое и ссылка его возвращает', async () => {
    const fetchMock = stubServer(() => board());
    const first = mountThread();
    expect(first.find('.link-btn').exists()).toBe(false); // сохранённого нет — ссылки нет
    await first.find('textarea').setValue('полдня писал ответ');
    expect(saved()).toBe('полдня писал ответ');
    first.unmount();
    document.body.innerHTML = '';

    // перезагрузка страницы: новое состояние приложения, хранилище то же
    const second = mountThread();
    const field = second.find('textarea');
    expect(field.element.value).toBe(''); // молча не подставляем
    expect(second.find('.link-btn').text()).toBe('Restore draft');
    await second.find('.link-btn').trigger('click');
    expect(field.element.value).toBe('полдня писал ответ');
    expect(second.find('.link-btn').exists()).toBe(false); // текст уже в поле
    expect(document.activeElement).toBe(field.element);

    // отправлено — черновика больше нет
    await second.find('button.btn').trigger('click');
    await flushPromises();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/chat')).toBe(true);
    expect(saved()).toBeNull();
    second.unmount();
    document.body.innerHTML = '';
  });
});

// --- поиск по чатам (карточка 174): по переписке, заголовку, id карточки и проекту; архив тоже находится ---
describe('поиск по чатам (карточка 174)', () => {
  it('находит чат по сообщению, по id карточки («вопрос по карточке 067») и по проекту', async () => {
    const first = thread([agent('Archive or delete?')]);
    const second: Thread = {
      dir: '2026-11-24T100000Z-aaaa1111-067-zapros-q',
      card: '067-zapros',
      created: '2026-11-24T100000Z',
      answered: true,
      lastFrom: 'user',
      messages: [agent('Как быть с токенами?'), owner('Никак.')],
    };
    const cards = [card(), card({ id: '067-zapros', name: 'app-067-zapros', slug: 'zapros', title: 'Запрос' })];
    stubServer(() => board(cards));
    state.value = { ...board(cards), questions: [first, second] };
    chatOpen.value = true;
    const wrapper = mount(ChatPanel, { attachTo: document.body });
    const rows = (): string[] => wrapper.findAll('.thread-row b').map((b) => b.text());
    expect(rows()).toEqual(['General chat', 'Задача', 'Запрос']); // общий чат — первой строкой
    await wrapper.find('.chat-query').setValue('067');
    // id карточки находится, даже когда его нет ни в заголовке, ни в тексте
    expect(rows()).toEqual(['Запрос']);
    await wrapper.find('.chat-query').setValue('никак');
    expect(rows()).toEqual(['Запрос']); // по ответу владельца, без учёта регистра
    await wrapper.find('.chat-query').setValue('приложение');
    expect(rows()).toEqual(['Задача', 'Запрос']); // по имени проекта
    await wrapper.find('.chat-query').setValue('нет такого');
    expect(wrapper.find('.chat-empty').text()).toBe('Nothing found');
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('чат из архива находится по первой строке и возвращается кнопкой — и открывается', async () => {
    const un = vi.spyOn(api, 'unarchiveThread').mockResolvedValue({ q: 'x' });
    const old = thread([agent('Which colour for the button?'), owner('A — blue.')]);
    const gone: ArchivedThread = {
      dir: old.dir,
      card: old.card,
      created: old.created,
      title: 'Which colour for the button?',
    };
    let restored = false; // после восстановления сервер отдаёт чат снова в списке
    const withGone = (): BoardState => ({ ...board([card()]), archive: { cards: [], threads: [gone] } });
    stubServer(() => (restored ? { ...board([card()]), questions: [old] } : withGone()));
    state.value = withGone();
    chatOpen.value = true;
    const wrapper = mount(ChatPanel, { attachTo: document.body });
    expect(wrapper.find('.chat-empty').text()).toBe('No other chats'); // без запроса архив в список не мешается
    await wrapper.find('.chat-query').setValue('colour');
    const row = wrapper.find('.thread-row-archived');
    expect(row.find('b').text()).toBe('Задача'); // заголовок чата — имя его карточки
    expect(row.find('.thread-preview').text()).toBe('In the archive · Which colour for the button?');
    restored = true;
    await row.find('button').trigger('click');
    await flushPromises();
    expect(un).toHaveBeenCalledWith(old.dir);
    expect(activeThread.value).toBe(old.dir);
    expect(wrapper.find('.chat-thread').exists()).toBe(true);
    un.mockRestore();
    wrapper.unmount();
    document.body.innerHTML = '';
  });
});

describe('удалённый доступ (UD-55)', () => {
  const accessState = (extra: Partial<AccessState>): AccessState => ({
    tool: { state: 'ready', source: 'bundled' },
    toolVersion: '0.5.0',
    on: false,
    url: null,
    key: null,
    devices: [],
    error: null,
    ...extra,
  });
  const stubAccess = (state: AccessState): Mock<(url: string, init?: RequestInit) => Promise<object>> => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit): Promise<object> =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(url.startsWith('/api/access') ? state : board()),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  const ACCESS_MOUNT = { attachTo: document.body, global: { provide: { [MODAL_ID]: 1 } } };

  afterEach(() => {
    window.history.replaceState(null, '/', '/');
    localStorage.clear();
  });

  it('инструмент не установлен — предложение поставить; установлен — «Дать доступ»', async () => {
    stubAccess(accessState({ tool: { state: 'missing', source: null } }));
    const missing = mount(AccessModal, ACCESS_MOUNT);
    await flushPromises();
    expect(missing.text()).toContain('virunx 0.5.0');
    expect(missing.findAll('button').some((b) => b.text() === 'Install')).toBe(true);
    missing.unmount();
    document.body.innerHTML = '';

    stubAccess(accessState({}));
    const ready = mount(AccessModal, ACCESS_MOUNT);
    await flushPromises();
    expect(ready.text()).toContain('Do not share a board with secrets');
    expect(ready.findAll('button').some((b) => b.text() === 'Share access')).toBe(true);
    ready.unmount();
    document.body.innerHTML = '';
  });

  it('доступ открыт: QR, код «имя/ключ», обратный отсчёт, устройства; «Закрыть доступ» идёт на сервер', async () => {
    const open = accessState({
      on: true,
      url: 'https://viboard-ab12.run.vishota.com',
      key: { value: 'k7m2q9', expiresAt: Date.now() + 90e3 },
      devices: [
        { id: 'd1', name: 'iPhone · Safari', createdAt: '2026-11-26T10:00:00Z', lastSeenAt: '2026-11-26T10:05:00Z' },
      ],
    });
    const fetchMock = stubAccess(open);
    const wrapper = mount(AccessModal, ACCESS_MOUNT);
    await flushPromises();
    expect(wrapper.find('svg.qr').exists()).toBe(true);
    expect(wrapper.find('.access-code').text()).toBe('viboard-ab12/k7m2q9');
    expect(wrapper.text()).toContain('iPhone · Safari');
    expect(wrapper.text()).toContain('The key expires in');
    const stop = wrapper.findAll('button').find((b) => b.text() === 'Stop sharing');
    void stop?.trigger('click');
    await flushPromises();
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/access/close')).toBe(true);
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('«Подключиться»: код «имя/ключ» открывает ссылку и запоминает устройство; неверный ввод — подсказка', async () => {
    const opened: string[] = [];
    const openSpy = vi.spyOn(window, 'open').mockImplementation((url: string | URL | undefined) => {
      opened.push(String(url));
      return null;
    });
    stubAccess(accessState({}));
    const wrapper = mount(AccessModal, ACCESS_MOUNT);
    await flushPromises();
    await wrapper.findAll('[role=tab]')[1]?.trigger('click');
    await wrapper.find('input[name=access-code]').setValue('VIBOARD-AB12/K7M2Q9');
    await wrapper.find('form').trigger('submit');
    expect(opened).toEqual(['https://viboard-ab12.run.vishota.com/?pair=k7m2q9']);
    expect(wrapper.text()).toContain('Saved devices');
    expect(localStorage.getItem('viboard.remoteDevices')).toContain('https://viboard-ab12.run.vishota.com');
    await wrapper.find('input[name=access-code]').setValue('просто текст');
    await wrapper.find('form').trigger('submit');
    expect(wrapper.text()).toContain('Enter the code as «name/key» or paste the link');
    openSpy.mockRestore();
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('доска другого устройства без сессии — поле ключа вместо пароля; ключ из ссылки уходит сам', async () => {
    const calls: string[] = [];
    let paired = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit): Promise<object> => {
        if (url === '/api/state')
          return paired
            ? Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(board())) })
            : Promise.resolve({
                ok: false,
                status: 401,
                text: () => Promise.resolve('{"error":"device access required","auth":"device"}'),
              });
        calls.push(`${String(init?.method)} ${url} ${typeof init?.body === 'string' ? init.body : ''}`);
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) });
      }),
    );
    localStorage.removeItem('viboard.onboarded'); // справка первого входа ещё не показана
    window.history.replaceState(null, '/', '/?pair=k7m2q9');
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    expect(authKind.value).toBe('device');
    expect(wrapper.findComponent(PairGate).exists()).toBe(true);
    expect(wrapper.findComponent(AuthGate).exists()).toBe(false);
    // найдено вживую: справка первого входа закрывала поле ключа — она ждёт первой видимой доски
    expect(wrapper.findComponent(HelpModal).exists()).toBe(false);
    expect(calls).toEqual(['POST /api/pair {"key":"k7m2q9"}']);
    // устройство подключилось: доска видна — теперь и справка
    paired = true;
    await sync();
    await flushPromises();
    expect(wrapper.findComponent(BoardView).exists()).toBe(true);
    expect(wrapper.findComponent(HelpModal).exists()).toBe(true);
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('устройство отозвали: доска уходит с экрана при следующем опросе — вместо неё поле ключа (найдено вживую)', async () => {
    let revoked = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string): Promise<object> =>
        revoked
          ? Promise.resolve({ ok: false, status: 401, text: () => Promise.resolve('{"auth":"device"}') })
          : Promise.resolve({
              ok: true,
              status: 200,
              text: () => Promise.resolve(JSON.stringify(board([card()]))),
            }),
      ),
    );
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.findComponent(BoardView).exists()).toBe(true);
    revoked = true;
    await sync();
    await flushPromises();
    expect(wrapper.findComponent(BoardView).exists()).toBe(false);
    expect(wrapper.findComponent(PairGate).exists()).toBe(true);
    expect(wrapper.text()).not.toContain(card().title);
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('окно на подключённом устройстве: доступом здесь не управляют — только подключение (найдено вживую)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string): Promise<object> =>
        Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: 'not found' }) }),
      ),
    );
    const wrapper = mount(AccessModal, ACCESS_MOUNT);
    await flushPromises();
    expect(wrapper.find('[role=tablist]').exists()).toBe(false);
    expect(wrapper.text()).toContain('This board is opened from another computer');
    expect(wrapper.find('input[name=access-code]').exists()).toBe(true);
    wrapper.unmount();
    document.body.innerHTML = '';
  });
});

describe('markdown в чате (карточка 171)', () => {
  it('варианты: строка с отступом под вариантом продолжает его; звёздочка и плюс — тоже маркер', () => {
    const first = [
      'Вопрос',
      '## Options',
      '- **A** — первый вариант,',
      '  продолжение варианта',
      '* второй вариант',
      '+ третий',
      '## Дальше',
      '- не вариант',
    ].join('\n');
    const wrapper = mount(ThreadView, { props: { thread: thread([agent(first)]) } });
    expect(wrapper.findAll('.variants button').map((b) => b.text())).toEqual([
      'A — первый вариант, продолжение варианта',
      'второй вариант',
      'третий',
    ]);
    wrapper.unmount();
  });

  it('пузырь агента: акцент с кодом внутри, варианты под пунктом и вложенный список рисуются как разметка', () => {
    const body = [
      '**Журнал `x` готов.**',
      '',
      '1. Пункт:',
      '   а) поправить;',
      '   б) оставить.',
      '- пункт',
      '  - вложенный',
    ].join('\n');
    const wrapper = mount(ThreadView, { props: { thread: thread([agent(body)]) } });
    // innerHTML, а не .html(): тест-утилита расставляет переносы между блочными тегами
    const html = wrapper.find('.msg.agent .md').element.innerHTML;
    expect(html).toContain('<strong>Журнал <code>x</code> готов.</strong>');
    expect(html).not.toContain('**');
    expect(html).toContain('Пункт:<br>а) поправить;<br>б) оставить.');
    expect(html).toContain('<ul><li><p>пункт</p><ul><li>вложенный</li></ul></li></ul>');
    wrapper.unmount();
  });
});

describe('кнопка «игнорировать вопрос» (карточка 170)', () => {
  afterEach(() => {
    window.history.replaceState(null, '/', '/');
    localStorage.clear();
  });

  it('в треде, который ждёт владельца, есть кнопка; по клику в чат уходит сообщение владельца', async () => {
    const send = vi.spyOn(api, 'sendMessage').mockResolvedValue({ file: 'x' });
    // карточка 168: проигнорированный чат уходит в архив
    const archive = vi.spyOn(api, 'archiveThread').mockResolvedValue({ q: 'x' });
    stubServer(() => board());
    activeThread.value = '2026-11-23T100000Z-aaaa1111-001-x-q';
    const wrapper = mount(ThreadView, { props: { thread: thread([agent('Вариант A или B?')]) } });
    const ignore = wrapper.findAll('button').find((b) => b.text() === 'Ignore');
    expect(ignore).toBeDefined();
    void ignore?.trigger('click');
    await flushPromises();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[1]).toContain('The owner ignored this question');
    expect(archive).toHaveBeenCalledWith('2026-11-23T100000Z-aaaa1111-001-x-q');
    expect(activeThread.value).toBeNull();
    send.mockRestore();
    archive.mockRestore();
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('после ответа владельца кнопки нет', () => {
    stubServer(() => board());
    const wrapper = mount(ThreadView, { props: { thread: thread([agent('Вопрос'), owner('Ответ')]) } });
    expect(wrapper.findAll('button').some((b) => b.text() === 'Ignore')).toBe(false);
    wrapper.unmount();
    document.body.innerHTML = '';
  });
});

// --- архив (карточка 168): архивировать из карточки и чата, вернуть из окна архива ---
const archivedCard = (extra: Partial<ArchivedCard> = {}): ArchivedCard => ({
  id: '009-old',
  name: 'app-009-old',
  project: 'app',
  priority: 2,
  title: 'Старая задача',
  labels: [],
  from: 'done',
  archivedAt: '2026-11-30T10:00:00Z',
  ...extra,
});
const archivedThread = (extra: Partial<ArchivedThread> = {}): ArchivedThread => ({
  dir: '2026-11-29T100000Z-aaaa1111-009-old-q',
  card: '009-old',
  created: '2026-11-29T100000Z',
  title: 'Option A?',
  ...extra,
});
const withArchive = (cards: ArchivedCard[], threads: ArchivedThread[]): BoardState => ({
  ...board(),
  archive: { cards, threads },
});

describe('архив (карточка 168)', () => {
  afterEach(() => setLocale('en'));

  it('в карточке кнопка «Archive»: у свободной включена и архивирует, у занятой выключена с пояснением', async () => {
    const archive = vi.spyOn(api, 'archiveCard').mockResolvedValue({ card: archivedCard() });
    const free = card();
    const locked = card({ name: 'app-002-y', id: '002-y', slug: 'y', column: 'doing', lockedBy: 'aaaa1111' });
    const snapshot = (): BoardState => board([free, locked]);
    const detailOf = (one: CardSummary) => ({
      card: {
        ...one,
        board: 'C:/boards/demo',
        dir: `C:/boards/demo/${one.column}/${one.name}`,
        meta: {},
        body: '',
        lockedAt: null,
      },
      entries: [],
      assetSizes: {},
    });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string): Promise<object> => {
        if (url.startsWith('/api/card?')) {
          const name = new URL(url, 'http://x').searchParams.get('name');
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(detailOf([free, locked].find((c) => c.name === name) ?? free)),
          });
        }
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(snapshot())) });
      }),
    );
    state.value = snapshot();
    const open = mount(CardModal, {
      props: { name: free.name },
      attachTo: document.body,
      global: { provide: { [MODAL_ID]: 1 } },
    });
    await flushPromises();
    const button = open.findAll('button').find((b) => b.text() === 'Archive');
    expect(button?.attributes('disabled')).toBeUndefined();
    await button?.trigger('click');
    await flushPromises();
    expect(archive).toHaveBeenCalledWith(free.name);
    open.unmount();
    const busy = mount(CardModal, {
      props: { name: locked.name },
      attachTo: document.body,
      global: { provide: { [MODAL_ID]: 1 } },
    });
    await flushPromises();
    const off = busy.findAll('button').find((b) => b.text() === 'Archive');
    expect(off?.attributes('disabled')).toBeDefined();
    expect(off?.attributes('title')).toBe('A card in progress cannot be archived');
    expect(archive).toHaveBeenCalledTimes(1);
    archive.mockRestore();
    busy.unmount();
    document.body.innerHTML = '';
  });

  it('в чате с ответом есть «Archive», в чате без ответа её нет; по клику чат уходит в архив', async () => {
    const archive = vi.spyOn(api, 'archiveThread').mockResolvedValue({ q: 'x' });
    stubServer(() => board());
    const waiting = mount(ThreadView, { props: { thread: thread([agent('Вопрос')]) } });
    expect(waiting.findAll('button').some((b) => b.text() === 'Archive')).toBe(false);
    waiting.unmount();
    activeThread.value = '2026-11-23T100000Z-aaaa1111-001-x-q';
    const answered = mount(ThreadView, { props: { thread: thread([agent('Вопрос'), owner('Ответ')]) } });
    const button = answered.findAll('button').find((b) => b.text() === 'Archive');
    void button?.trigger('click');
    await flushPromises();
    expect(archive).toHaveBeenCalledWith('2026-11-23T100000Z-aaaa1111-001-x-q');
    expect(activeThread.value).toBeNull();
    archive.mockRestore();
    answered.unmount();
  });

  it('окно архива: карточки и чаты одним списком, новые сверху; поиск сужает; «Restore» возвращает', async () => {
    const unCard = vi.spyOn(api, 'unarchiveCard').mockResolvedValue({ card: card({ column: 'done' }) });
    const unThread = vi.spyOn(api, 'unarchiveThread').mockResolvedValue({ q: 'x' });
    const newer = archivedCard({
      id: '010-newer',
      name: 'app-010-newer',
      title: 'Новее',
      archivedAt: '2026-12-01T09:00:00Z',
    });
    const snapshot = (): BoardState => withArchive([newer, archivedCard()], [archivedThread()]);
    stubServer(snapshot);
    state.value = snapshot();
    const wrapper = mount(ArchiveModal, { attachTo: document.body, global: { provide: { [MODAL_ID]: 1 } } });
    expect(wrapper.findAll('.archive-main b').map((b) => b.text())).toEqual(['Новее', 'Старая задача', 'Option A?']);
    expect(wrapper.findAll('.archive-kind').map((k) => k.text())).toEqual(['card', 'card', 'chat']);
    // у чата видно его карточку — даже когда она лежит в том же архиве
    expect(wrapper.findAll('.archive-meta')[2]?.text()).toBe('chat · Старая задача');
    expect(wrapper.findAll('.archive-meta')[1]?.text()).toBe('009-old · Приложение · P2 · done/');
    await wrapper.find('input').setValue('option');
    expect(wrapper.findAll('.archive-main b').map((b) => b.text())).toEqual(['Option A?']);
    await wrapper.find('input').setValue('нет такого');
    expect(wrapper.find('.empty').text()).toBe('Nothing found');
    await wrapper.find('input').setValue('');
    const buttons = wrapper.findAll('.archive-row button');
    expect(buttons.map((b) => b.text())).toEqual(['Restore', 'Restore', 'Restore']);
    await buttons[1]?.trigger('click');
    await flushPromises();
    expect(unCard).toHaveBeenCalledWith('app-009-old');
    await buttons[2]?.trigger('click');
    await flushPromises();
    expect(unThread).toHaveBeenCalledWith('2026-11-29T100000Z-aaaa1111-009-old-q');
    // уведомления других тестов живут свои 4,5 секунды — смотрим последние два
    expect(toasts.value.slice(-2).map((x) => x.text)).toEqual([
      'Card restored to done',
      'Chat restored — it is back in the Chat list',
    ]);
    unCard.mockRestore();
    unThread.mockRestore();
    wrapper.unmount();
    document.body.innerHTML = '';
  });

  it('пустой архив говорит об этом; кнопка в шапке открывает окно, ?archive=1 — то же самое', async () => {
    stubServer(() => board());
    const empty = mount(ArchiveModal, { attachTo: document.body, global: { provide: { [MODAL_ID]: 1 } } });
    expect(empty.find('.empty').text()).toBe('The archive is empty');
    empty.unmount();
    document.body.innerHTML = '';
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    const button = wrapper.findAll('button').find((b) => b.text() === 'Archive');
    expect(button).toBeDefined();
    await button?.trigger('click');
    await flushPromises();
    expect(document.body.querySelectorAll('.archive-query').length).toBe(1);
    expect(window.location.search).toContain('archive=1');
    expect(document.body.textContent).toContain('The archive is empty');
    wrapper.unmount();
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/?archive=1');
    const again = mount(App, { attachTo: document.body });
    await flushPromises();
    await flushPromises();
    expect(document.body.querySelectorAll('.archive-query').length).toBe(1);
    again.unmount();
    document.body.innerHTML = '';
  });

  it('по-русски окно и кнопки говорят по-русски', () => {
    stubServer(() => withArchive([archivedCard()], []));
    state.value = withArchive([archivedCard()], []);
    setLocale('ru');
    const wrapper = mount(ArchiveModal, { attachTo: document.body, global: { provide: { [MODAL_ID]: 1 } } });
    expect(wrapper.find('h3').text()).toBe('Архив');
    expect(wrapper.find('input').attributes('placeholder')).toBe('Поиск в архиве');
    expect(wrapper.find('.archive-kind').text()).toBe('карточка');
    expect(wrapper.find('.archive-row button').text()).toBe('Восстановить');
    expect(t('Card restored to {column}', { column: 'done' })).toBe('Карточка восстановлена в done');
    wrapper.unmount();
    document.body.innerHTML = '';
  });
});

// --- общий чат (карточка 231): владелец пишет, не прерывая агентов; адресаты — теги сессий ---
describe('общий чат (карточка 231)', () => {
  const GENERAL_DIR = '2026-12-25T100000Z-owner---q';
  const general = (messages: Message[]): Thread => ({
    ...thread(messages),
    card: '',
    dir: GENERAL_DIR,
    created: '2026-12-25T100000Z',
    answered: true,
  });
  /** Сервер: состояние — snapshot; «начать общий чат» отвечает папкой, сообщение — успехом. */
  function stubChat(snapshot: () => BoardState): Mock<(url: string, init?: RequestInit) => Promise<object>> {
    const fetchMock = vi.fn((url: string, _init?: RequestInit): Promise<object> => {
      if (url === '/api/state') {
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(snapshot())) });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(url === '/api/chat/general' ? { q: GENERAL_DIR } : { file: 'x' }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }
  const sent = (
    fetchMock: Mock<(url: string, init?: RequestInit) => Promise<object>>,
    url: string,
  ): Record<string, unknown> => {
    const body = fetchMock.mock.calls.find((c) => c[0] === url)?.[1]?.body;
    return typeof body === 'string' ? (JSON.parse(body) as Record<string, unknown>) : {};
  };
  const headButtons = (wrapper: ReturnType<typeof mount>): string[] =>
    wrapper.findAll('.chat-head button').map((b) => b.text());
  const chips = (wrapper: ReturnType<typeof mount>): string[] => wrapper.findAll('.chat-to .chip').map((c) => c.text());
  /** Три карточки: одну держит aaaa1111; в другой последним писал агент вне done/; третья — в done/. */
  const withAgents = (): BoardState =>
    board([
      card({ lockedBy: 'aaaa1111' }),
      card({
        id: '003-z',
        name: 'app-003-z',
        slug: 'z',
        lastEntry: { time: '2026-11-22T100000Z', tag: 'bbbb2222', type: 'review' },
      }),
      card({
        id: '002-y',
        name: 'app-002-y',
        slug: 'y',
        column: 'done',
        lastEntry: { time: '2026-11-23T100000Z', tag: 'done9999', type: 'done' },
      }),
    ]);

  it('в списке «Общий чат» — первой строкой; не начат — открыт как пустой: подсказка, «кому», без действий над чатом', async () => {
    stubChat(() => board());
    chatOpen.value = true;
    const wrapper = mount(ChatPanel, { attachTo: document.body });
    const rows = wrapper.findAll('.thread-row');
    expect(rows[0]?.text()).toContain('General chat');
    expect(rows[0]?.text()).toContain('Not started: your first message begins it');
    expect(wrapper.find('.chat-empty').text()).toBe('No other chats'); // под закреплённой строкой — о карточках

    await rows[0]?.trigger('click');
    await flushPromises();
    expect(activeThread.value).toBe('general');
    expect(wrapper.find('.chat-hint').text()).toContain('The general chat is not started yet');
    expect(wrapper.find('textarea').attributes('placeholder')).toBe('The first message starts the general chat');
    expect(wrapper.find('.chat-to').text()).toContain('To:');
    expect(chips(wrapper)).toEqual(['everyone']); // агентов на доске нет — только «всем»
    expect(headButtons(wrapper)).toEqual(['‹', '✕']); // ни «Игнорировать», ни «Архив»
    wrapper.unmount();
  });

  it('другой чат без карточки (общий вопрос агента) не пропадает из списка', () => {
    // общий чат — первый чат без карточки; второй такой остаётся рядовой строкой
    const legacy: Thread = {
      ...thread([agent('Общий вопрос от агента')]),
      card: '',
      dir: '2026-12-25T090000Z-aaaa1111---q',
      created: '2026-12-25T090000Z',
    };
    const snapshot = (): BoardState => ({ ...board(), questions: [general([owner('Всем привет')]), legacy] });
    stubChat(snapshot);
    state.value = snapshot();
    chatOpen.value = true;
    const wrapper = mount(ChatPanel, { attachTo: document.body });
    const rows = wrapper.findAll('.thread-row');
    expect(rows).toHaveLength(2);
    expect(rows.some((r) => r.text().includes('Общий вопрос от агента'))).toBe(true);
    wrapper.unmount();
  });

  it('первое сообщение создаёт общий чат с адресатами и открывает его; кому — держащие карточки и писавшие вне done/', async () => {
    const fetchMock = stubChat(withAgents);
    state.value = withAgents();
    chatOpen.value = true;
    activeThread.value = 'general';
    const wrapper = mount(ChatPanel, { attachTo: document.body });
    // держащий карточку — первым, дальше по свежести записи; карточка в done/ и записи владельца не в счёт
    expect(chips(wrapper)).toEqual(['everyone', 'aaaa1111', 'bbbb2222']);
    await wrapper.findAll('.chat-to .chip')[2]?.trigger('click');
    await wrapper.findAll('.chat-to .chip')[1]?.trigger('click');
    expect(wrapper.findAll('.chat-to .chip.chip-on').map((c) => c.text())).toEqual(['aaaa1111', 'bbbb2222']); // «всем» уже не выбран

    await wrapper.find('textarea').setValue('После карточки возьми 279');
    await wrapper.find('.composer .btn').trigger('click');
    await flushPromises();
    expect(sent(fetchMock, '/api/chat/general')).toEqual({
      text: 'После карточки возьми 279',
      to: ['bbbb2222', 'aaaa1111'],
    });
    expect(activeThread.value).toBe(GENERAL_DIR);
    wrapper.unmount();
  });

  it('в начатом общем чате: адресат виден на сообщении, уходит с адресатами; после отправки — снова «всем»', async () => {
    // доска с начатым общим чатом: сообщение «всем» и сообщение одной сессии
    const started = (): BoardState => ({
      ...withAgents(),
      questions: [general([owner('Всем привет'), { ...owner('Только тебе'), to: ['aaaa1111'] }])],
    });
    const fetchMock = stubChat(started);
    state.value = started();
    chatOpen.value = true;
    activeThread.value = GENERAL_DIR;
    const wrapper = mount(ChatPanel, { attachTo: document.body });
    expect(wrapper.find('.chat-hint').exists()).toBe(false);
    expect(wrapper.find('textarea').attributes('placeholder')).toBe('Message');
    expect(wrapper.findAll('.msg-to').map((n) => n.text())).toEqual(['→ aaaa1111']); // у «всем» адресата нет
    expect(headButtons(wrapper)).toEqual(['‹', 'Archive', '✕']); // нет ни карточки, ни вопроса — только архив

    await wrapper.findAll('.chat-to .chip')[1]?.trigger('click');
    await wrapper.find('textarea').setValue('Собери отчёт');
    await wrapper.find('.composer .btn').trigger('click');
    await flushPromises();
    expect(sent(fetchMock, '/api/chat')).toEqual({ q: GENERAL_DIR, text: 'Собери отчёт', to: ['aaaa1111'] });
    expect(wrapper.findAll('.chat-to .chip.chip-on').map((c) => c.text())).toEqual(['everyone']);
    wrapper.unmount();
  });

  it('пока сообщение уходит, поздний ответ не стирает нового адресата и новый текст; не ушло — возвращается', async () => {
    // найдено вживую: ответ предыдущей отправки пришёл, когда следующий адресат уже выбран, — и стёр его
    const started = (): BoardState => ({ ...withAgents(), questions: [general([owner('Всем привет')])] });
    let release: () => void = () => undefined;
    let ok = true;
    const fetchMock = vi.fn((url: string, _init?: RequestInit): Promise<object> => {
      if (url === '/api/state') {
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(started())) });
      }
      // ответ сервера — по команде теста: запрос «висит», пока его не отпустят
      return new Promise((resolve) => {
        release = () =>
          resolve(
            ok
              ? { ok: true, status: 200, json: () => Promise.resolve({ file: 'x' }) }
              : { ok: false, status: 500, json: () => Promise.resolve({ error: 'disk full' }) },
          );
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    state.value = started();
    chatOpen.value = true;
    activeThread.value = GENERAL_DIR;
    const wrapper = mount(ChatPanel, { attachTo: document.body });
    const field = wrapper.find('textarea');
    const chosen = (): string[] => wrapper.findAll('.chat-to .chip.chip-on').map((c) => c.text());
    const send = async (): Promise<void> => {
      await wrapper.find('.composer .btn').trigger('click');
    };

    await wrapper.findAll('.chat-to .chip')[1]?.trigger('click');
    await field.setValue('Первое');
    await send();
    expect(field.element.value).toBe(''); // поле освобождено сразу — ответ ещё не пришёл
    // ответ не пришёл: владелец выбирает следующего адресата и пишет следующее
    await wrapper.findAll('.chat-to .chip')[2]?.trigger('click');
    await field.setValue('Второе');
    release();
    await flushPromises();
    expect(chosen()).toEqual(['bbbb2222']);
    expect(field.element.value).toBe('Второе');
    expect(sent(fetchMock, '/api/chat')).toEqual({ q: GENERAL_DIR, text: 'Первое', to: ['aaaa1111'] });

    // не ушло — текст и адресаты возвращаются, набранное за это время не пропадает
    await field.setValue('Не ушло');
    ok = false;
    await send();
    await field.setValue('Успел набрать');
    release();
    await flushPromises();
    expect(field.element.value).toBe('Не ушло\n\nУспел набрать');
    expect(chosen()).toEqual(['bbbb2222']);
    expect(toasts.value.at(-1)?.text).toBe('disk full');
    wrapper.unmount();
  });

  it('в ветке карточки выбора адресатов нет', () => {
    stubChat(() => board([card()]));
    const wrapper = mount(ThreadView, { props: { thread: thread([agent('Вопрос')]) } });
    expect(wrapper.find('.chat-to').exists()).toBe(false);
    wrapper.unmount();
  });
});
