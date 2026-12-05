import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { BoardState } from '../../src/core/types.js';
import FilterBar from '../../ui/src/components/FilterBar.vue';
import ModalHost from '../../ui/src/components/ModalHost.vue';
import { api } from '../../ui/src/api';
import { setLocale } from '../../ui/src/i18n';
import { modals } from '../../ui/src/modal';
import { filters, resetFilters, state } from '../../ui/src/store';

// Удаление проекта из строки фильтров: кнопка — только при выбранном проекте, запрос — только после «да».

const button = (selector: string): HTMLButtonElement => {
  const found = document.querySelector<HTMLButtonElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetFilters();
  modals.splice(0);
  state.value = null;
  document.body.innerHTML = '';
});

describe('удаление проекта', () => {
  it('спрашивает владельца; «Отмена» ничего не шлёт, «да» удаляет выбранный', async () => {
    setLocale('en');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const remove = vi.spyOn(api, 'deleteProject').mockResolvedValue({ deleted: 'app' });
    state.value = {
      cards: [],
      labels: [],
      projects: [{ id: 'app', name: 'App', path: '' }],
    } as unknown as BoardState;
    const bar = mount(FilterBar, { attachTo: document.body });
    const host = mount(ModalHost, { attachTo: document.body });
    expect(bar.find('.filter-delete-project').exists()).toBe(false);
    filters.project = 'app';
    await flushPromises();
    await bar.find('.filter-delete-project').trigger('click');
    await flushPromises();
    button('.overlay .btn-sec').click();
    await flushPromises();
    expect(remove).not.toHaveBeenCalled();
    await bar.find('.filter-delete-project').trigger('click');
    await flushPromises();
    button('.overlay .btn-danger').click();
    await flushPromises();
    expect(remove).toHaveBeenCalledWith('app');
    expect(filters.project).toBe('');
    bar.unmount();
    host.unmount();
  });
});
