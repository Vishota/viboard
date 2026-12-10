import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { BoardState, ReplaceResult } from '../../src/core/types.js';
import App from '../../ui/src/App.vue';
import HelpModal from '../../ui/src/components/HelpModal.vue';
import ModalHost from '../../ui/src/components/ModalHost.vue';
import ReplaceModal from '../../ui/src/components/ReplaceModal.vue';
import { api } from '../../ui/src/api';
import { setLocale } from '../../ui/src/i18n';
import { modals, openModal } from '../../ui/src/modal';
import { state, stopPolling } from '../../ui/src/store';

// UD-68: окно временной копии предлагает закрыть работающую версию и заменить её; пока идёт замена — не закрывается;
// не получилось — говорит, что случилось и как закрыть самому, и предлагает повторить или пропустить.

const LAUNCHER = 'C:\\Downloads\\viboard-desktop 9.9.9.exe';
let host: VueWrapper | undefined;

async function open(): Promise<VueWrapper> {
  openModal(ReplaceModal, { launcher: LAUNCHER });
  host = mount(ModalHost, { attachTo: document.body });
  await flushPromises();
  return host;
}

function button(text: string): ReturnType<VueWrapper['findAll']>[number] {
  const found = host?.findAll('button').find((item) => item.text() === text);
  if (found === undefined) throw new Error(`no button «${text}»`);
  return found;
}

const board = (): BoardState => ({
  root: 'C:/boards/demo',
  board: { path: 'C:/boards/demo', source: 'default', defaultPath: 'C:/boards/demo', isDefault: true, exists: true },
  version: '9.9.9',
  columns: ['todo'],
  cards: [],
  projects: [],
  questions: [],
  archive: { cards: [], threads: [] },
  prompts: { board: 'b', executor: 'e', reviewer: 'r', manager: 'm' },
  labels: [],
  protocol: { installed: '0.2.1', current: '0.2.1' },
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

beforeEach(() => {
  setLocale('ru');
  state.value = board();
});

afterEach(() => {
  host?.unmount();
  host = undefined;
  modals.splice(0);
  stopPolling();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('окно замены (UD-68)', () => {
  it('предлагает: какая версия готова, предупреждение о несохранённом тексте, «Пропустить» и «Закрыть и обновить»', async () => {
    const wrapper = await open();
    expect(wrapper.text()).toContain('Обновить viboard');
    expect(wrapper.text()).toContain('Готова версия 9.9.9');
    expect(wrapper.text()).toContain('не сохранённый в его окне текст пропадёт');
    expect(button('Пропустить')).toBeDefined();
    expect(button('Закрыть и обновить')).toBeDefined();
  });

  it('«Пропустить» закрывает окно и ничего не заменяет', async () => {
    const run = vi.spyOn(api, 'replaceRun');
    await open();
    await button('Пропустить').trigger('click');
    expect(run).not.toHaveBeenCalled();
    expect(modals).toHaveLength(0);
  });

  it('не получилось закрыть — что случилось, какие процессы, как закрыть самому и какой файл запускать; «Повторить» работает', async () => {
    const run = vi.spyOn(api, 'replaceRun').mockResolvedValue({ ok: false, reason: 'processes', pids: [4242, 777] });
    const wrapper = await open();
    await button('Закрыть и обновить').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Не получилось обновить');
    expect(wrapper.text()).toContain('процессы 4242, 777 всё ещё работают');
    expect(wrapper.text()).toContain('Ctrl+Shift+Esc');
    expect(wrapper.text()).toContain(LAUNCHER);
    expect(button('Повторить')).toBeDefined();

    run.mockResolvedValue({ ok: true });
    await button('Повторить').trigger('click');
    await flushPromises();
    expect(run).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain('Готово — viboard открывается из папки установки');
  });

  it('пока идёт замена — окно не закрывается: ни крестиком, ни фоном, ни Esc; кнопок нет', async () => {
    vi.spyOn(api, 'replaceRun').mockImplementation(() => new Promise<ReplaceResult>(() => {}));
    const wrapper = await open();
    await button('Закрыть и обновить').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Закрываем работающий viboard');
    expect(wrapper.findAll('button').map((item) => item.text())).toEqual(['✕']);

    await wrapper.find('.modal-close').trigger('click');
    await wrapper.find('.overlay').trigger('mousedown');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(modals).toHaveLength(1);
  });

  it.each<[ReplaceResult, string]>([
    [{ ok: false, reason: 'processes', pids: [] }, 'Перезагрузите компьютер'],
    [{ ok: false, reason: 'check', detail: 'PowerShell is gone' }, 'Не удалось узнать, работает ли viboard'],
    [{ ok: false, reason: 'start', detail: 'ENOENT' }, 'Файл установки не сделал своё дело'],
    [{ ok: false, reason: 'unchanged' }, 'программа осталась прежней'],
  ])('остальные причины читаются хозяином: %j', async (result, words) => {
    vi.spyOn(api, 'replaceRun').mockResolvedValue(result);
    const wrapper = await open();
    await button('Закрыть и обновить').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain(words);
    expect(button('Повторить')).toBeDefined();
  });
});

describe('когда окно предложения открывается (UD-68)', () => {
  const ELECTRON = 'Mozilla/5.0 (Windows NT 10.0) Electron/38 Chrome/142 viboard-desktop';
  const hadAgent = window.navigator.userAgent;

  function stubServer(replace: object | null): Mock<(url: string) => Promise<object>> {
    const fetchMock = vi.fn((url: string): Promise<object> => {
      const body = url === '/api/state' ? board() : url === '/api/replace' ? replace : null;
      return Promise.resolve(
        body === null
          ? { ok: false, status: 404, text: () => Promise.resolve('{}') }
          : {
              ok: true,
              status: 200,
              json: () => Promise.resolve(body),
              text: () => Promise.resolve(JSON.stringify(body)),
            },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  afterEach(() => {
    Object.defineProperty(window.navigator, 'userAgent', { value: hadAgent, configurable: true });
  });

  it('в окне exe временной копии — открывается первым, с путём файла; в браузере вопроса нет', async () => {
    const inElectron = stubServer({ available: true, launcher: LAUNCHER });
    Object.defineProperty(window.navigator, 'userAgent', { value: ELECTRON, configurable: true });
    const wrapper = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(inElectron.mock.calls.map((call) => call[0])).toContain('/api/replace');
    const modal = wrapper.findComponent(ReplaceModal);
    expect(modal.exists()).toBe(true);
    expect(modal.text()).toContain('Обновить viboard');
    // справки первого входа поверх предложения нет
    expect(wrapper.findComponent(HelpModal).exists()).toBe(false);
    wrapper.unmount();
    modals.splice(0);

    // браузер: запроса нет, окна нет
    Object.defineProperty(window.navigator, 'userAgent', { value: hadAgent, configurable: true });
    const inBrowser = stubServer({ available: true, launcher: LAUNCHER });
    const plain = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(inBrowser.mock.calls.map((call) => call[0])).not.toContain('/api/replace');
    expect(plain.findComponent(ReplaceModal).exists()).toBe(false);
    plain.unmount();

    const installed = stubServer({ available: false });
    Object.defineProperty(window.navigator, 'userAgent', { value: ELECTRON, configurable: true });
    const normal = mount(App, { attachTo: document.body });
    await flushPromises();
    expect(installed.mock.calls.map((call) => call[0])).toContain('/api/replace');
    expect(normal.findComponent(ReplaceModal).exists()).toBe(false);
    normal.unmount();
  });
});
