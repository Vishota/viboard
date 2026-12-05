import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { BoardState, CardSummary } from '../../src/core/types.js';
import BoardView from '../../ui/src/components/BoardView.vue';
import { setLocale } from '../../ui/src/i18n';
import { state } from '../../ui/src/store';

// Панель связанных задач: только карточки с ярлыками; панель и кнопка стоят вне прокручиваемого ряда колонок.

const card = (extra: Partial<CardSummary>): CardSummary => ({
  name: 'app-001-x',
  id: '001-x',
  slug: 'x',
  column: 'todo',
  project: 'app',
  priority: 3,
  title: 'Labelled',
  lockedBy: null,
  lockedAt: null,
  assets: 0,
  log: 0,
  answered: false,
  labels: ['agent'],
  lastEntry: null,
  ...extra,
});

afterEach(() => {
  localStorage.clear();
  state.value = null;
});

describe('панель связанных задач', () => {
  it('открывается кнопкой, показывает только карточки с ярлыками и закрывается крестиком', async () => {
    setLocale('en');
    state.value = {
      columns: ['todo'],
      cards: [card({}), card({ name: 'app-002-y', id: '002-y', title: 'Bare', labels: [] })],
      projects: [],
      questions: [],
    } as unknown as BoardState;
    const wrapper = mount(BoardView);
    expect(wrapper.find('.checklist-panel').exists()).toBe(false);
    await wrapper.find('.checklist-toggle').trigger('click');
    expect(wrapper.findAll('.checklist-title').map((n) => n.text())).toEqual(['Labelled']);
    expect(wrapper.find('.board .checklist-panel').exists()).toBe(false);
    await wrapper.find('.checklist-close').trigger('click');
    expect(wrapper.find('.board .checklist-toggle').exists()).toBe(false);
    expect(wrapper.find('.checklist-toggle').exists()).toBe(true);
    wrapper.unmount();
  });
});
