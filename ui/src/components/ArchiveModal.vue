<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import type { ArchivedCard, ArchivedThread } from '@core/types';
import { api } from '../api';
import { formatDateTime, stampMs } from '../format';
import { MODAL_ID, closeModal, toast } from '../modal';
import { projectName, state, sync } from '../store';
import ModalShell from './ModalShell.vue';
import { t } from '../i18n';

const modalId = inject(MODAL_ID);
const query = ref('');
/** Ключ строки, которая восстанавливается прямо сейчас: пока сервер отвечает, кнопки ждут. */
const busy = ref('');

/** Строка архива — карточка или чат одним списком; время — когда карточка ушла в архив, чат — когда создан. */
interface Row {
  key: string;
  kind: 'card' | 'thread';
  title: string;
  meta: string;
  at: number;
  card?: ArchivedCard;
  thread?: ArchivedThread;
}

const ms = (iso: string): number => {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
};

/** Карточка чата: на доске, в архиве — или просто id. */
function cardLabel(id: string): string {
  const live = state.value?.cards.find((c) => c.id === id);
  if (live) return live.title || live.id;
  const archived = state.value?.archive.cards.find((c) => c.id === id);
  return archived ? archived.title || archived.id : id;
}

const rows = computed<Row[]>(() => {
  const archive = state.value?.archive;
  const cards: Row[] = (archive?.cards ?? []).map((card) => ({
    key: `card:${card.name}`,
    kind: 'card',
    title: card.title || card.id,
    meta: `${card.id} · ${projectName(card.project)} · P${card.priority} · ${card.from}/`,
    at: ms(card.archivedAt),
    card,
  }));
  const threads: Row[] = (archive?.threads ?? []).map((thread) => ({
    key: `thread:${thread.dir}`,
    kind: 'thread',
    title: thread.title,
    meta: t('chat') + (thread.card === '' ? '' : ` · ${cardLabel(thread.card)}`),
    at: stampMs(thread.created),
    thread,
  }));
  return [...cards, ...threads].sort((a, b) => b.at - a.at);
});

const shown = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (q === '') return rows.value;
  return rows.value.filter((row) => `${row.title}\n${row.meta}`.toLowerCase().includes(q));
});

/** В архиве только читают и восстанавливают — правок там нет (слово владельца). */
async function restore(row: Row): Promise<void> {
  if (busy.value !== '') return;
  busy.value = row.key;
  try {
    if (row.card) {
      const { card } = await api.unarchiveCard(row.card.name);
      toast(t('Card restored to {column}', { column: card.column }), 'ok');
    } else if (row.thread) {
      await api.unarchiveThread(row.thread.dir);
      toast(t('Chat restored — it is back in the Chat list'), 'ok');
    }
    await sync();
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  } finally {
    busy.value = '';
  }
}
</script>

<template>
  <ModalShell @close="closeModal(modalId)">
    <h3>{{ t('Archive') }}</h3>
    <input
      v-model="query"
      class="archive-query"
      type="search"
      :placeholder="t('Search the archive')"
      :aria-label="t('Search the archive')"
      autofocus
    />
    <p v-if="rows.length === 0" class="empty">{{ t('The archive is empty') }}</p>
    <p v-else-if="shown.length === 0" class="empty">{{ t('Nothing found') }}</p>
    <ul v-else class="archive-list">
      <li v-for="row in shown" :key="row.key" class="archive-row">
        <span class="archive-kind">{{ row.kind === 'card' ? t('card') : t('chat') }}</span>
        <span class="archive-main">
          <b>{{ row.title }}</b>
          <span class="archive-meta">{{ row.meta }}</span>
        </span>
        <time>{{ formatDateTime(row.at) }}</time>
        <button type="button" class="btn-sec btn-mini" :disabled="busy !== ''" @click="restore(row)">
          {{ t('Restore') }}
        </button>
      </li>
    </ul>
  </ModalShell>
</template>
