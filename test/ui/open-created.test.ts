import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { BoardState, CardDetail, CardSummary } from '../../src/core/types.js';
import CardModal from '../../ui/src/components/CardModal.vue';
import ModalHost from '../../ui/src/components/ModalHost.vue';
import TaskModal from '../../ui/src/components/TaskModal.vue';
import { setLocale } from '../../ui/src/i18n';
import { modals, openModal } from '../../ui/src/modal';
import { state } from '../../ui/src/store';
import { queryNow } from '../../ui/src/url';

// Карточка 278: созданная карточка открывается — её не приходится искать на доске.
// Карточка 279 (форма): окно с формой во всю высоту экрана, уголка ручного ресайза нет.

const summary = (extra: Partial<CardSummary> = {}): CardSummary => ({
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
  labels: [],
  lastEntry: null,
  ...extra,
});

const one = summary();
const fresh = summary({ name: 'app-002-y', id: '002-y', slug: 'y', title: 'Новая задача' });

const board = (cards: CardSummary[]): BoardState => ({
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

const detailOf = (card: CardSummary, body: string): CardDetail => ({
  card: {
    board: 'C:/boards/demo',
    column: card.column,
    dir: `C:/boards/demo/todo/${card.name}`,
    name: card.name,
    id: card.id,
    slug: card.slug,
    project: card.project,
    priority: card.priority,
    title: card.title,
    meta: {},
    body,
    lockedBy: null,
    lockedAt: null,
    log: [],
    assets: [],
    labels: [],
  },
  entries: [],
  assetSizes: {},
});

let wrapper: VueWrapper;
const settle = async (): Promise<void> => {
  await flushPromises();
  await flushPromises();
  await flushPromises();
};
const type = async (input: string, value: string): Promise<void> => {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`.overlay ${input}`);
  if (!field) throw new Error(`no field ${input}`);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await flushPromises();
};
const button = (text: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')]
    .filter((b) => b.textContent.trim() === text)
    .at(-1);
  if (!found) throw new Error(`no button «${text}»`);
  return found;
};
const windows = (): number => document.querySelectorAll('.overlay').length;
const headings = (): (string | undefined)[] =>
  [...document.querySelectorAll('.overlay h2')].map((h) => h.textContent ?? undefined);

beforeEach(() => {
  setLocale('en');
  // «Создать» отвечает новой карточкой; состояние после создания — с ней; окно карточки читает её же
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit): Promise<object> => {
      const respond = (value: unknown): object => ({ ok: true, status: 200, json: () => Promise.resolve(value) });
      if (init?.method === 'POST') {
        return Promise.resolve(respond({ card: url === '/api/card' ? fresh : one }));
      }
      if (url === '/api/state') {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(JSON.stringify(board([one, fresh]))),
        });
      }
      return Promise.resolve(respond(detailOf(url.includes('app-002-y') ? fresh : one, 'Постановка')));
    }),
  );
  state.value = board([one]);
  wrapper = mount(ModalHost, { attachTo: document.body });
});

afterEach(() => {
  wrapper.unmount();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  state.value = null;
});

describe('созданная карточка открывается (карточка 278)', () => {
  it('«Создать»: окно формы уступает место окну новой карточки — окно одно, в адресе её имя', async () => {
    openModal(TaskModal);
    await settle();
    await type('#task-title', 'Новая задача');
    await type('#task-body', 'Описание');
    button('Create').click();
    await settle();

    expect(windows()).toBe(1);
    expect(document.querySelector('.overlay form.card-form')).toBeNull(); // формы больше нет
    expect(headings()).toEqual(['Новая задача']); // открыта созданная, а не первая попавшаяся
    expect(modals.map((m) => m.props)).toEqual([{ name: 'app-002-y' }]);
    expect(queryNow().get('card')).toBe('app-002-y');
    expect(queryNow().get('task')).toBeNull();
  });

  it('сохранённая правка остаётся в окне карточки: второго окна не появляется', async () => {
    openModal(CardModal, { name: 'app-001-x' });
    await settle();
    button('Edit').click();
    await settle();
    await type('#task-title', 'Задача (правка)');
    button('Save').click();
    await settle();

    expect(windows()).toBe(1);
    expect(modals.map((m) => m.props)).toEqual([{ name: 'app-001-x' }]);
    expect(document.querySelector('.overlay form.card-form')).toBeNull();
    expect(headings()).toEqual(['Задача']);
  });
});

describe('форма карточки: во всю высоту, без уголка (карточка 279)', () => {
  it('окно новой задачи и окно правки — во всю высоту; просмотр карточки — как был', async () => {
    const panel = (): DOMTokenList | undefined => document.querySelector('.overlay .modal')?.classList;

    openModal(TaskModal);
    await settle();
    expect(panel()?.contains('modal-fill')).toBe(true);
    expect(document.querySelector('.overlay #task-body')?.closest('.field-grow')).not.toBeNull();
    openModal(CardModal, { name: 'app-001-x' });
    await settle();
    expect(document.querySelectorAll('.overlay .modal')[1]?.classList.contains('modal-fill')).toBe(false);
    button('Edit').click();
    await settle();
    expect(document.querySelectorAll('.overlay .modal')[1]?.classList.contains('modal-fill')).toBe(true);
  });
  // сама таблица стилей — test/node/uistyle.test.ts: в проекте интерфейса нет типов Node
});
