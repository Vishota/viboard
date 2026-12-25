<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ArchivedThread, CardSummary, Thread } from '@core/types';
import { api } from '../api';
import { attachmentName, formatDateTime, preview, stampMs } from '../format';
import { GENERAL_THREAD, activeThread, cardTitle, chatOpen, projectName, state, sync } from '../store';
import { toast } from '../modal';
import ThreadView from './ThreadView.vue';
import { t } from '../i18n';

const questions = computed(() => state.value?.questions ?? []);
const archived = computed(() => state.value?.archive.threads ?? []);
/** Карточка 231: общий чат — один на доску (тред без карточки); не начат — null. */
const general = computed(() => questions.value.find((x) => x.card === '') ?? null);
/** Не начатый общий чат открыт как пустой: первое сообщение владельца создаст его (ThreadView). */
const freshChat: Thread = {
  dir: GENERAL_THREAD,
  card: '',
  created: '',
  answered: false,
  lastFrom: 'agent',
  messages: [],
};
const thread = computed<Thread | null>(() => {
  if (activeThread.value === GENERAL_THREAD) return general.value ?? freshChat;
  return questions.value.find((x) => x.dir === activeThread.value) ?? null;
});
/**
 * Список без общего чата: он всегда первой строкой. Прочие чаты без карточки (общий вопрос агента)
 * остаются строками — ни один чат не пропадает из списка.
 */
const cardThreads = computed(() => questions.value.filter((x) => x !== general.value));

/** Последнее сообщение треда одной строкой — для списка. */
function lastLine(x: Thread): string {
  const last = x.messages.at(-1);
  if (!last) return '';
  return last.attachment === null ? preview(last.body) : `📎 ${attachmentName(last.attachment)}`;
}

/** Карточка ветки: в списке чата видно её проект — вопрос однозначно связан с карточкой (карточка 057). */
const cardOf = (x: Thread): CardSummary | undefined => state.value?.cards.find((c) => c.id === x.card);

const title = (x: Thread): string => (x.card === '' ? t('General chat') : cardTitle(x.card));

// --- поиск по чатам (карточка 174) ---
// Ищет по всей переписке, заголовку чата, id его карточки («вопрос по карточке 067») и проекту.
const chatQuery = ref('');
const needle = computed(() => chatQuery.value.trim().toLowerCase());

/** Карточка на доске или в архиве: её имя — заголовок чата, её проект — плашка. */
const cardAnywhere = (id: string): { title: string; project: string } => {
  const live = state.value?.cards.find((c) => c.id === id);
  if (live) return { title: live.title || live.id, project: projectName(live.project) };
  const gone = state.value?.archive.cards.find((c) => c.id === id);
  return gone ? { title: gone.title || gone.id, project: projectName(gone.project) } : { title: id, project: '' };
};

const liveHits = computed(() =>
  needle.value === ''
    ? cardThreads.value
    : questions.value.filter((x) =>
        [title(x), x.card, cardAnywhere(x.card).project, ...x.messages.map((m) => m.body)]
          .join('\n')
          .toLowerCase()
          .includes(needle.value),
      ),
);
// Карточка 168: чат мог уже уйти в архив — он тоже находится (по первой строке, id карточки, проекту)
// и возвращается прямо из поиска. Текста его переписки в состоянии доски нет.
const archivedHits = computed(() =>
  needle.value === ''
    ? []
    : archived.value.filter((a) =>
        [a.title, a.card, cardAnywhere(a.card).project].join('\n').toLowerCase().includes(needle.value),
      ),
);

const restoring = ref('');
async function restore(item: ArchivedThread): Promise<void> {
  if (restoring.value !== '') return;
  restoring.value = item.dir;
  try {
    await api.unarchiveThread(item.dir);
    await sync();
    activeThread.value = item.dir;
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  } finally {
    restoring.value = '';
  }
}
</script>

<template>
  <aside class="chat" :class="{ open: chatOpen }" :aria-hidden="!chatOpen">
    <template v-if="chatOpen">
      <ThreadView v-if="thread" :thread="thread" @back="activeThread = null" @close="chatOpen = false" />
      <template v-else>
        <header class="chat-head">
          <h2>{{ t('Chat') }}</h2>
          <button type="button" class="icon-btn" :title="t('Close')" @click="chatOpen = false">✕</button>
        </header>
        <div class="chat-search">
          <input
            v-model="chatQuery"
            class="chat-query"
            type="search"
            :placeholder="t('Search chats')"
            :aria-label="t('Search chats')"
          />
        </div>
        <div class="chat-list">
          <!-- карточка 231: общий чат — всегда первой строкой; не начат — его начнёт первое сообщение владельца -->
          <button v-if="needle === ''" type="button" class="thread-row" @click="activeThread = GENERAL_THREAD">
            <span class="dot" :class="{ unread: general?.lastFrom === 'agent' }"></span>
            <span class="thread-main">
              <span class="thread-top">
                <b>{{ t('General chat') }}</b>
                <time v-if="general">{{ formatDateTime(stampMs(general.created)) }}</time>
              </span>
              <span class="thread-preview">{{
                general ? lastLine(general) : t('Not started: your first message begins it')
              }}</span>
            </span>
          </button>
          <p v-if="needle === '' && cardThreads.length === 0" class="empty chat-empty">{{ t('No other chats') }}</p>
          <p v-else-if="needle !== '' && liveHits.length === 0 && archivedHits.length === 0" class="empty chat-empty">
            {{ t('Nothing found') }}
          </p>
          <button v-for="x in liveHits" :key="x.dir" type="button" class="thread-row" @click="activeThread = x.dir">
            <span class="dot" :class="{ unread: x.lastFrom === 'agent' }"></span>
            <span class="thread-main">
              <span class="thread-top">
                <b>{{ title(x) }}</b>
                <span v-if="cardOf(x)" class="chip">{{ projectName(cardOf(x)?.project ?? '') }}</span>
                <time>{{ formatDateTime(stampMs(x.created)) }}</time>
              </span>
              <span class="thread-preview">{{ lastLine(x) }}</span>
            </span>
          </button>
          <!-- Карточка 168: найденный в архиве чат возвращается отсюда и открывается -->
          <div v-for="a in archivedHits" :key="a.dir" class="thread-row thread-row-archived">
            <span class="dot"></span>
            <span class="thread-main">
              <span class="thread-top">
                <b>{{ a.card === '' ? t('General chat') : cardAnywhere(a.card).title }}</b>
                <span v-if="a.card !== '' && cardAnywhere(a.card).project !== ''" class="chip">
                  {{ cardAnywhere(a.card).project }}
                </span>
                <time>{{ formatDateTime(stampMs(a.created)) }}</time>
              </span>
              <span class="thread-preview">{{ t('In the archive') }} · {{ a.title }}</span>
            </span>
            <button type="button" class="btn-sec btn-mini" :disabled="restoring !== ''" @click="restore(a)">
              {{ t('Restore') }}
            </button>
          </div>
        </div>
      </template>
    </template>
  </aside>
</template>
