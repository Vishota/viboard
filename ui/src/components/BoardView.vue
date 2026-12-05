<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import BoardColumn from './BoardColumn.vue';
import ColumnModal from './ColumnModal.vue';
import { openModal } from '../modal';
import { state } from '../store';
import { t } from '../i18n';

const STORAGE_KEY = 'viboard.checklist.open';
const open = ref(localStorage.getItem(STORAGE_KEY) === '1');
const panelRef = ref<HTMLElement | null>(null);

watch(open, (v) => {
  try {
    localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (v) void nextTick(() => panelRef.value?.focus());
});

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) open.value = false;
}
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

/** Карточки, у которых есть хотя бы один ярлык — «связанные задачи» для чек-листа. */
const related = computed(() => {
  const cards = state.value?.cards ?? [];
  const seen = new Set<string>();
  const out: typeof cards = [];
  for (const c of cards) {
    if (c.labels.length === 0) continue;
    if (seen.has(c.name)) continue;
    seen.add(c.name);
    out.push(c);
  }
  return out;
});

function statusIcon(c: (typeof related.value)[number]): string {
  if (c.column === 'done') return '✅';
  if (c.column === 'blocked') return '🚫';
  return '⏳';
}
</script>

<template>
  <!-- панель и кнопка — вне прокручиваемого ряда колонок, иначе уезжают вместе с ним -->
  <div class="board-wrap">
    <div class="board">
      <BoardColumn v-for="column in state?.columns ?? []" :key="column" :column="column" />
      <button type="button" class="column-add" @click="openModal(ColumnModal)">{{ t('+ column') }}</button>
    </div>
    <button v-if="!open" type="button" class="checklist-toggle" :aria-pressed="open" @click="open = true">
      ☑ {{ t('Checklist') }}
    </button>
    <aside
      v-if="open"
      ref="panelRef"
      tabindex="-1"
      class="checklist-panel"
      role="dialog"
      :aria-label="t('Related tasks')"
      @keydown.esc.prevent="open = false"
    >
      <h3>
        {{ t('Related tasks') }}
        <button type="button" class="checklist-close" :aria-label="t('Close')" @click="open = false">✕</button>
      </h3>
      <ul v-if="related.length > 0" class="checklist">
        <li v-for="c in related" :key="c.name" class="checklist-item">
          <span class="checklist-status">{{ statusIcon(c) }}</span>
          <span class="checklist-title">{{ c.title || c.id }}</span>
        </li>
      </ul>
      <p v-else class="empty">{{ t('empty') }}</p>
    </aside>
  </div>
</template>
