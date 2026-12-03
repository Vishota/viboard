import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { BoardState, CardDetail, CardSummary } from '../../src/core/types.js';
import CardModal from '../../ui/src/components/CardModal.vue';
import ModalHost from '../../ui/src/components/ModalHost.vue';
import TaskModal from '../../ui/src/components/TaskModal.vue';
import { setLocale } from '../../ui/src/i18n';
import { openModal } from '../../ui/src/modal';
import { state } from '../../ui/src/store';

// Карточка 190: закрыть окно карточки — потерять написанное. Крестик, фон, Esc и «Отмена» спрашивают владельца,
// если в форме есть что терять; пустую форму и сохранённую карточку закрывают без вопросов.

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

const one = summary();
const detail: CardDetail = {
  card: {
    board: 'C:/boards/demo',
    column: 'todo',
    dir: 'C:/boards/demo/todo/app-001-x',
    name: 'app-001-x',
    id: '001-x',
    slug: 'x',
    project: 'app',
    priority: 3,
    title: 'Задача',
    meta: {},
    body: 'Постановка',
    lockedBy: null,
    lockedAt: null,
    log: [],
    assets: [],
    labels: [],
  },
  entries: [],
  assetSizes: {},
};

let wrapper: VueWrapper;
const backdrop = (): HTMLDivElement => {
  const overlay = document.querySelector<HTMLDivElement>('.overlay');
  if (!overlay) throw new Error('no window is open');
  return overlay;
};
const form = (): HTMLFormElement => {
  const found = document.querySelector<HTMLFormElement>('.overlay form.card-form');
  if (!found) throw new Error('the card form is not open');
  return found;
};
/** Кнопка по тексту — из верхнего окна: у формы и у вопроса есть по кнопке «Cancel». */
const button = (text: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')]
    .filter((b) => b.textContent.trim() === text)
    .at(-1);
  if (!found) throw new Error(`no button «${text}»`);
  return found;
};
const topTitle = (): string | null => [...document.querySelectorAll('.overlay h3')].at(-1)?.textContent ?? null;
const settle = async (): Promise<void> => {
  await flushPromises();
  await flushPromises();
  await flushPromises();
};
const type = async (input: string, value: string): Promise<void> => {
  const field = form().querySelector<HTMLInputElement | HTMLTextAreaElement>(input);
  if (!field) throw new Error(`no field ${input}`);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  await flushPromises();
};
const escape = async (): Promise<void> => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await flushPromises();
};
const clickBackdrop = async (): Promise<void> => {
  backdrop().dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  await flushPromises();
};
const windows = (): number => document.querySelectorAll('.overlay').length;
const question = (): string | null => document.querySelector('.overlay .confirm-text')?.textContent ?? null;

beforeEach(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string): Promise<object> =>
      String(url).startsWith('/api/card')
        ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(detail) })
        : Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(board([one]))) }),
    ),
  );
  state.value = board([one]);
  wrapper = mount(ModalHost, { attachTo: document.body });
  await flushPromises();
});

afterEach(() => {
  wrapper.unmount();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  state.value = null;
});

describe('новая карточка: закрыть — не потерять', () => {
  it('пустая форма закрывается без вопросов: отмена, крестик, фон, Esc', async () => {
    openModal(TaskModal);
    await flushPromises();
    expect(windows()).toBe(1);
    button('Cancel').click();
    await flushPromises();
    expect(windows()).toBe(0);

    openModal(TaskModal);
    await flushPromises();
    document.querySelector<HTMLButtonElement>('.overlay .modal-close')?.click();
    await flushPromises();
    expect(windows()).toBe(0);

    openModal(TaskModal);
    await flushPromises();
    await clickBackdrop();
    expect(windows()).toBe(0);

    openModal(TaskModal);
    await flushPromises();
    await escape();
    expect(windows()).toBe(0);
    expect(question()).toBeNull();
  });

  it('написанное: «Отмена» спрашивает; «Отмена» в вопросе оставляет форму, «Не сохранять» закрывает — один вопрос', async () => {
    openModal(TaskModal);
    await flushPromises();
    await type('#task-title', 'Срочная задача');
    button('Cancel').click();
    await flushPromises();
    expect(windows()).toBe(2);
    expect(question()).toBe('The card is not created. What you have typed and pasted here will be lost.');
    button('Cancel').click(); // в вопросе — остаёмся
    await flushPromises();
    expect(windows()).toBe(1);
    expect(form().querySelector<HTMLInputElement>('#task-title')?.value).toBe('Срочная задача');
    button('Cancel').click();
    await flushPromises();
    expect(windows()).toBe(2);
    button('Discard').click();
    await flushPromises();
    expect(windows()).toBe(0);
  });

  it('клик по затемнённому фону спрашивает; вопрос закрывается крестиком и Esc, форма остаётся', async () => {
    openModal(TaskModal);
    await flushPromises();
    await type('#task-body', 'Описание');
    await clickBackdrop();
    expect(windows()).toBe(2);
    expect(question()).not.toBeNull();
    await escape(); // Esc относится к вопросу: «нет» — форма остаётся
    expect(windows()).toBe(1);
    expect(form().querySelector<HTMLTextAreaElement>('#task-body')?.value).toBe('Описание');
    await clickBackdrop();
    expect(windows()).toBe(2);
    document.querySelectorAll<HTMLButtonElement>('.overlay .modal-close')[1]?.click(); // крестик вопроса
    await flushPromises();
    expect(windows()).toBe(1);
    await clickBackdrop();
    button('Discard').click();
    await flushPromises();
    expect(windows()).toBe(0);
  });

  it('вставленный скриншот — тоже написанное: окно не закрывается молча', async () => {
    openModal(TaskModal);
    await flushPromises();
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: { files: [new File(['x'], 'shot.png', { type: 'image/png' })], getData: () => '' },
    });
    form().dispatchEvent(paste);
    await flushPromises();
    button('Cancel').click();
    await flushPromises();
    expect(windows()).toBe(2);
    expect(question()).not.toBeNull();
  });

  it('Esc с написанным спрашивает; по-русски вопрос по-русски', async () => {
    setLocale('ru');
    openModal(TaskModal);
    await flushPromises();
    await type('#task-title', 'Задача');
    await escape();
    expect(windows()).toBe(2);
    expect(topTitle()).toBe('Закрыть без сохранения?');
    expect(question()).toBe('Карточка не создана. Написанное и вставленное здесь пропадёт.');
    button('Не сохранять').click();
    await flushPromises();
    expect(windows()).toBe(0);
    setLocale('en');
  });

  it('выбор приоритета и ярлыка у новой карточки — не написанное: окно закрывается без вопроса', async () => {
    openModal(TaskModal);
    await flushPromises();
    form().querySelector<HTMLInputElement>('input[name="priority"][value="1"]')?.click();
    await flushPromises();
    await escape();
    expect(windows()).toBe(0);
  });
});

describe('правка карточки', () => {
  it('неизменённая закрывается свободно; изменённая — крестик спрашивает, «Отмена» формы тоже', async () => {
    openModal(CardModal, { name: 'app-001-x' });
    await settle();
    button('Edit').click();
    await flushPromises();
    await escape();
    expect(windows()).toBe(0);
    expect(question()).toBeNull();

    openModal(CardModal, { name: 'app-001-x' });
    await settle();
    button('Edit').click();
    await flushPromises();
    await type('#task-title', 'Задача (правка)');
    document.querySelector<HTMLButtonElement>('.overlay .modal-close')?.click();
    await flushPromises();
    expect(windows()).toBe(2);
    expect(question()).toBe('The changes are not saved. The card stays as it was.');
    button('Cancel').click();
    await flushPromises();
    expect(windows()).toBe(1);
    expect(form().querySelector<HTMLInputElement>('#task-title')?.value).toBe('Задача (правка)'); // правка на месте

    button('Cancel').click(); // «Отмена» формы: вернуться к просмотру — тоже спросить
    await flushPromises();
    expect(windows()).toBe(2);
    button('Discard').click();
    await flushPromises();
    expect(windows()).toBe(1);
    expect(document.querySelector('.overlay form.card-form')).toBeNull(); // окно карточки открыто, форма ушла
    expect(document.body.textContent).toContain('Постановка');
  });
});
