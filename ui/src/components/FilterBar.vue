<script setup lang="ts">
// Карточка 044: поиск и фильтры карточек — по тексту, проекту, приоритету, состоянию.
import { computed } from 'vue';
import { api } from '../api';
import { confirmDialog, toast } from '../modal';
import { filterActive, filters, resetFilters, state, sync, visibleCount } from '../store';
import { t } from '../i18n';

const PRIORITIES = [1, 2, 3, 4, 5] as const;

const projects = computed(() => state.value?.projects ?? []);
const total = computed(() => state.value?.cards.length ?? 0);
/** Известные ярлыки доски и те, что стоят на карточках (карточка 059). */
const labelNames = computed(() =>
  [...new Set([...(state.value?.labels ?? []), ...(state.value?.cards.flatMap((c) => c.labels) ?? [])])].sort(),
);

/** Убрать выбранный проект из projects.yml — только после «да»; карточки остаются на доске. */
async function deleteProject(): Promise<void> {
  const project = projects.value.find((p) => p.id === filters.project);
  if (!project) return;
  const count = state.value?.cards.filter((c) => c.project === project.id).length ?? 0;
  const yes = await confirmDialog({
    title: t('Delete project «{name}»?', { name: project.name }),
    message: t('Its cards stay on the board ({count}). The project folder is not touched.', { count }),
    confirmLabel: t('Delete project'),
  });
  if (!yes) return;
  try {
    await api.deleteProject(project.id);
    filters.project = '';
    await sync();
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error));
  }
}

function togglePriority(n: number): void {
  filters.priorities = filters.priorities.includes(n)
    ? filters.priorities.filter((p) => p !== n)
    : [...filters.priorities, n].sort();
}
</script>

<template>
  <div class="filterbar">
    <input
      v-model="filters.query"
      class="filter-query"
      type="search"
      name="search"
      :placeholder="t('Search')"
      :aria-label="t('Search')"
    />
    <select v-model="filters.project" class="filter-project" :aria-label="t('Project')">
      <option value="">{{ t('All projects') }}</option>
      <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
    </select>
    <button v-if="filters.project" type="button" class="btn-danger filter-delete-project" @click="deleteProject">
      {{ t('Delete project') }}
    </button>
    <div class="filter-group" role="group" :aria-label="t('Priority')">
      <button
        v-for="n in PRIORITIES"
        :key="n"
        type="button"
        class="chip filter-priority"
        :class="[`chip-p${n}`, { on: filters.priorities.includes(n) }]"
        :aria-pressed="filters.priorities.includes(n)"
        @click="togglePriority(n)"
      >
        P{{ n }}
      </button>
    </div>
    <select v-model="filters.label" class="filter-project" :aria-label="t('Labels')">
      <option value="">{{ t('All labels') }}</option>
      <option v-for="name in labelNames" :key="name" :value="name">{{ name }}</option>
    </select>
    <div class="filter-group">
      <button
        type="button"
        class="chip filter-toggle"
        :class="{ on: filters.locked }"
        :aria-pressed="filters.locked"
        @click="filters.locked = !filters.locked"
      >
        {{ t('In progress') }}
      </button>
      <button
        type="button"
        class="chip filter-toggle"
        :class="{ on: filters.waiting }"
        :aria-pressed="filters.waiting"
        @click="filters.waiting = !filters.waiting"
      >
        {{ t('Waiting for you') }}
      </button>
    </div>
    <span v-if="filterActive" class="filter-count">{{
      t('{shown} of {total} cards', { shown: visibleCount, total })
    }}</span>
    <button v-if="filterActive" type="button" class="icon-btn" :title="t('Clear filters')" @click="resetFilters()">
      ✕
    </button>
  </div>
</template>
