import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { BoardState } from '../../src/core/types.js';
import CardForm from '../../ui/src/components/CardForm.vue';
import { setLocale } from '../../ui/src/i18n';
import { toasts } from '../../ui/src/modal';
import { state } from '../../ui/src/store';

// Карточка 187: скриншот из буфера (Ctrl+V) в форме карточки — превью, вложение при сохранении.
const snapshot = (): BoardState => ({
  root: 'C:/boards/demo',
  board: { path: 'C:/boards/demo', source: 'default', defaultPath: 'C:/boards/demo', isDefault: true, exists: true },
  version: '0.1.0',
  columns: ['backlog', 'todo', 'doing', 'blocked', 'review', 'done'],
  cards: [],
  projects: [{ id: 'demo', name: 'Demo', path: 'C:/proj/demo' }],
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
});

/** Сервер на заглушке: запоминает обращения; создаёт карточку demo-001-x, состояние — без изменений. */
let calls: { url: string; init?: RequestInit }[] = [];
let attachOk = true;
let fetchMock: Mock<(url: string, init?: RequestInit) => Promise<object>>;
let revoke: Mock<(...args: unknown[]) => unknown>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T12:00:00Z'));
  calls = [];
  attachOk = true;
  state.value = snapshot();
  fetchMock = vi.fn((url: string, init?: RequestInit): Promise<object> => {
    calls.push({ url, init });
    if (url === '/api/state') {
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(snapshot())) });
    }
    const ok = attachOk || !url.startsWith('/api/attach');
    return Promise.resolve({
      ok,
      status: ok ? 200 : 500,
      json: () => Promise.resolve(ok ? { card: { name: 'demo-001-x', id: '001-x' } } : { error: 'disk full' }),
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  // happy-dom без blob-адресов: превью хватает и такого
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:shot'),
    configurable: true,
    writable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', { value: (revoke = vi.fn()), configurable: true, writable: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  state.value = null;
  toasts.value.splice(0);
  setLocale('en');
});

const png = (): File => new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' });

/** Настоящая вставка в форму: снимки в files, текст — в getData. */
async function paste(wrapper: VueWrapper, files: File[], text = ''): Promise<void> {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { files, getData: () => text } });
  wrapper.find('form').element.dispatchEvent(event);
  await flushPromises();
}

async function fill(wrapper: VueWrapper): Promise<void> {
  await wrapper.find('#task-title').setValue('Задача');
  await wrapper.find('#task-body').setValue('Текст задания');
}

const urls = (): (string | undefined)[] => calls.map((c) => c.url);

describe('форма карточки: скриншот через Ctrl+V (карточка 187)', () => {
  it('снимок из буфера — превью с именем по времени; текст и обычные файлы вставляются как обычно', async () => {
    const wrapper = mount(CardForm, { attachTo: document.body });
    expect(wrapper.find('.hint').text()).toBe('Paste a screenshot with Ctrl+V');
    expect(wrapper.find('.shots').exists()).toBe(false);

    await paste(wrapper, [png(), png()]);
    const shots = wrapper.findAll('.shot img');
    expect(shots).toHaveLength(2);
    expect(shots[0]?.attributes('alt')).toMatch(/^screenshot-\d{8}-\d{6}\.png$/u);
    expect(shots[1]?.attributes('alt')).toMatch(/^screenshot-\d{8}-\d{6}-2\.png$/u); // две за одну секунду
    expect(shots[0]?.attributes('src')).toBe('blob:shot');
    expect(wrapper.text()).toContain('Screenshots are attached on save');

    await paste(wrapper, [new File(['x'], 'note.txt', { type: 'text/plain' })], 'вставь меня');
    expect(wrapper.findAll('.shot img')).toHaveLength(2); // не снимок — форма не трогает
    wrapper.unmount();
  });

  it('создание: карточка, затем по запросу на снимок с её именем, затем обновление доски', async () => {
    const wrapper = mount(CardForm, { attachTo: document.body });
    await fill(wrapper);
    const first = png();
    await paste(wrapper, [first, png()]);
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(urls()).toEqual([
      '/api/card',
      expect.stringMatching(/^\/api\/attach\?card=demo-001-x&name=screenshot-\d{8}-\d{6}\.png$/u),
      expect.stringMatching(/^\/api\/attach\?card=demo-001-x&name=screenshot-\d{8}-\d{6}-2\.png$/u),
      '/api/state',
    ]);
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[1]?.init?.body).toBe(first); // сам файл из буфера
    expect(calls[1]?.init?.method).toBe('POST');
    expect(wrapper.emitted('saved')).toHaveLength(1);
    wrapper.unmount();
  });

  it('правка: снимки уходят в карточку под именем из ответа (папка могла переименоваться); крестик убирает превью', async () => {
    const wrapper = mount(CardForm, {
      props: { card: { name: 'old-001-x', title: 'Задача', body: 'Текст', project: 'demo', priority: 3 } },
      attachTo: document.body,
    });
    await paste(wrapper, [png()]);
    await wrapper.find('.shot button').trigger('click');
    expect(wrapper.find('.shots').exists()).toBe(false);
    expect(revoke).toHaveBeenCalledWith('blob:shot');

    await paste(wrapper, [png()]);
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(urls()).toEqual([
      '/api/card/edit',
      expect.stringMatching(/^\/api\/attach\?card=demo-001-x&name=/u),
      '/api/state',
    ]);
    wrapper.unmount();
  });

  it('снимок не вложился — карточка создана, тост о числе неудачных; по-русски — по-русски', async () => {
    setLocale('ru');
    attachOk = false;
    const wrapper = mount(CardForm, { attachTo: document.body });
    expect(wrapper.find('.hint').text()).toBe('Ctrl+V — вставить скриншот');
    await fill(wrapper);
    await paste(wrapper, [png()]);
    expect(wrapper.text()).toContain('Скриншоты вложатся при сохранении');
    expect(wrapper.find('.shot button').attributes('title')).toBe('Убрать');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(toasts.value.map((x) => x.text)).toEqual(['Скриншотов не вложено: 1']);
    expect(wrapper.emitted('saved')).toHaveLength(1);
    wrapper.unmount();
  });
});
