<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Thread } from '@core/types';
import { api } from '../api';
import { draftOf, saveDraft } from '../drafts';
import { GENERAL_THREAD, activeThread, cardTitle, state, sync } from '../store';
import { openModal, toast } from '../modal';
import CardModal from './CardModal.vue';
import MessageBubble from './MessageBubble.vue';
import { stampMs } from '../format';
import { t } from '../i18n';

const props = defineProps<{ thread: Thread }>();
const emit = defineEmits<{ back: []; close: [] }>();

/** Карточка 231: общий чат — тред без карточки; пока владелец его не начал, первое сообщение создаёт его. */
const general = computed(() => props.thread.card === '');
const fresh = computed(() => props.thread.dir === GENERAL_THREAD);

const MAX_FILE = 20 * 1048576;
/** Раздел вариантов: `## Options` (протокол) и `## Варианты` (доски, начатые на русском протоколе). */
const VARIANTS = ['## Options', '## Варианты'];

// Карточка 154: поле открывается пустым; набранный текст сохраняется по мере ввода и возвращается
// незаметной ссылкой «восстановить черновик» — молча подставлять его в поле нельзя.
const saved = ref(draftOf(props.thread.dir));
const draft = ref('');
watch(draft, (value) => {
  saveDraft(props.thread.dir, value);
  saved.value = value;
});
/** Ссылка видна, только когда есть сохранённый текст, а поле пустое. */
const canRestore = computed(() => saved.value.trim() !== '' && draft.value === '');
function restoreDraft(): void {
  draft.value = saved.value;
  input.value?.focus();
}

const busy = ref(false);
/** Карточка 170: «Игнорировать» шлёт в тред сообщение владельца — агент читает его вместе со всем тредом и не ждёт ответа. */
const IGNORED =
  'The owner ignored this question: it is no longer relevant. Do not wait for an answer — read the whole thread and continue.';
/** Игнорировать можно вопрос, который ещё ждёт владельца. */
const canIgnore = computed(() => !props.thread.answered && props.thread.messages.length > 0);
/** Карточка 168: в архив уходят только чаты с ответом — вопрос без ответа сначала отвечают или игнорируют. */
const canArchive = computed(() => props.thread.answered);
const list = ref<HTMLElement | null>(null);
const input = ref<HTMLTextAreaElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

const first = computed(() => props.thread.messages[0]?.body ?? '');
/** Карточка 057: из ветки — в её карточку. */
const card = computed(() => state.value?.cards.find((c) => c.id === props.thread.card));
function openCard(): void {
  if (card.value) openModal(CardModal, { name: card.value.name });
}
const variantsAt = computed(() => {
  const found = VARIANTS.map((marker) => first.value.indexOf(marker)).filter((at) => at >= 0);
  return found.length > 0 ? Math.min(...found) : -1;
});
/** Первое сообщение без раздела вариантов — они показываются кнопками. */
const intro = computed(() => (variantsAt.value < 0 ? first.value : first.value.slice(0, variantsAt.value).trim()));
/** Вариант — строка пункта раздела; строка с отступом под ним продолжает вариант (карточка 171: продолжение терялось). */
const variants = computed(() => {
  if (variantsAt.value < 0) return [];
  const options: string[] = [];
  for (const line of first.value.slice(variantsAt.value).split('\n').slice(1)) {
    if (/^#{1,6}\s/u.test(line)) break; // следующий раздел — варианты кончились
    const option = /^\s*[-*+]\s+(.*)$/u.exec(line);
    if (option?.[1] !== undefined) options.push(option[1]);
    else if (/^\s+\S/u.test(line) && options.length > 0)
      options[options.length - 1] = `${options.at(-1)} ${line.trim()}`;
  }
  // разметку варианта убираем: кнопка и ответ владельца читаются как текст (найдено вживую: «**A.** путь»)
  return options.map((text) => text.replaceAll('**', ''));
});
/** Быстрые ответы — до первого ответа владельца, как в первом сообщении треда. */
const quick = computed(() => variants.value.length > 0 && !props.thread.answered);

const title = computed(() => (general.value ? t('General chat') : cardTitle(props.thread.card)));

/**
 * Карточка 231: кому сообщение — сессии, которые держат карточки или последними писали в карточки вне done/.
 * Держащие — первыми, дальше по свежести записи.
 */
const agents = computed(() => {
  const seen = new Map<string, number>();
  for (const c of state.value?.cards ?? []) {
    if (c.lockedBy) seen.set(c.lockedBy, Number.MAX_SAFE_INTEGER);
    const last = c.lastEntry;
    if (last && last.tag !== 'owner' && last.tag !== 'ui-owner' && c.column !== 'done') {
      seen.set(last.tag, Math.max(seen.get(last.tag) ?? 0, stampMs(last.time)));
    }
  }
  for (const m of props.thread.messages) {
    if (m.side === 'agent') seen.set(m.session, Math.max(seen.get(m.session) ?? 0, m.time ?? 0));
  }
  return [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
});
/** Выбранные адресаты; пусто — всем. Сбрасывается после отправки. */
const to = ref<string[]>([]);
function toggleTo(tag: string): void {
  to.value = to.value.includes(tag) ? to.value.filter((x) => x !== tag) : [...to.value, tag];
}

function scrollToEnd(): void {
  const el = list.value;
  if (el) el.scrollTop = el.scrollHeight;
}

/** Новые сообщения не проглатываются: список доскролливается, поле ввода не трогается. */
watch(
  () => props.thread.messages.length,
  async () => {
    await nextTick();
    scrollToEnd();
  },
  { immediate: true },
);

/**
 * Высота поля — по тексту (через CSSOM, без встроенных стилей в разметке). Карточка 279: растёт до максимально
 * возможной высоты — сколько в панели чата не занято шапкой и прочим; сообщения уступают место, но не ниже своего
 * min-height (style.css): найдено вживую — без него поле выталкивало кнопку «Отправить» за край панели.
 */
function autosize(): void {
  const el = input.value;
  if (!el) return;
  let room = 140; // вне панели чата — прежний потолок
  const panel = el.closest<HTMLElement>('.chat-thread');
  if (panel) {
    let taken = 0;
    let kept = 0;
    for (const node of panel.children) {
      if (node.classList.contains('msgs')) kept = parseFloat(getComputedStyle(node).minHeight) || 0;
      else if (node instanceof HTMLElement) {
        // композер посчитан вместе с полем — высоту поля вычитаем, она и пересчитывается
        taken += node.offsetHeight - (node.querySelector('textarea') === el ? el.offsetHeight : 0);
      }
    }
    room = panel.clientHeight - taken - kept;
  }
  el.style.height = '38px';
  el.style.height = `${Math.min(el.scrollHeight, Math.max(room, 38))}px`;
}

onMounted(() => {
  scrollToEnd();
  autosize();
  input.value?.focus();
  window.addEventListener('resize', autosize); // окно изменилось — текст перелёг по-новому
});
onBeforeUnmount(() => window.removeEventListener('resize', autosize));

/** Ввод: пересчитать сразу и после перерисовки — ссылка «восстановить черновик» уходит и освобождает место. */
function typed(): void {
  autosize();
  void nextTick(autosize);
}

async function send(text: string): Promise<void> {
  const value = text.trim();
  if (value === '' || busy.value) return;
  // адресаты — в момент отправки; поле и «кому» освобождаются сразу, не дожидаясь ответа сервера:
  // пока запрос идёт, владелец может уже выбрать следующего адресата и начать писать — поздний ответ
  // не должен это стирать (найдено вживую: сообщение уходило без адресата)
  const addresses = general.value ? to.value : [];
  busy.value = true;
  to.value = [];
  draft.value = '';
  try {
    if (fresh.value) {
      // карточка 231: общий чат начинает владелец — первым сообщением
      const { q } = await api.startGeneralChat(value, addresses);
      activeThread.value = q;
    } else {
      await api.sendMessage(props.thread.dir, value, addresses);
    }
    await sync();
    await nextTick();
    scrollToEnd();
    autosize();
    input.value?.focus();
  } catch (e) {
    // не ушло — текст и адресаты возвращаются; набранное за это время не пропадает
    draft.value = draft.value === '' ? value : `${value}\n\n${draft.value}`;
    to.value = [...new Set([...addresses, ...to.value])];
    toast(e instanceof Error ? e.message : String(e));
  } finally {
    busy.value = false;
  }
}

/** Карточка 168: чат — в архив; панель возвращается к списку, восстановление — из окна архива. */
async function archive(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await api.archiveThread(props.thread.dir);
    activeThread.value = null;
    await sync();
    toast(t('Chat archived — restore it from the Archive window'), 'ok');
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  } finally {
    busy.value = false;
  }
}

/** Карточка 170: «Игнорировать» шлёт в чат сообщение владельца — агент читает его со всем тредом и не ждёт ответа.
 *  Карточка 168: чат уходит в архив. Набранный черновик не трогаем — он вернётся вместе с чатом. */
async function ignore(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  try {
    await api.sendMessage(props.thread.dir, IGNORED);
    await api.archiveThread(props.thread.dir);
    activeThread.value = null;
    await sync();
    toast(t('Question ignored — the chat is in the Archive window'), 'ok');
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
    await sync(); // сообщение могло уйти до того, как архив отказал
  } finally {
    busy.value = false;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    void send(draft.value);
  }
}

async function attach(event: Event): Promise<void> {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const file = target.files?.[0];
  target.value = '';
  if (!file || busy.value) return;
  if (file.size > MAX_FILE) {
    toast(t('File is larger than 20 MB'));
    return;
  }
  busy.value = true;
  try {
    await api.attachThread(props.thread.dir, file, file.name);
    await sync();
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="chat-thread">
    <header class="chat-head">
      <button type="button" class="btn-sec btn-mini" :title="t('Back to list')" @click="emit('back')">‹</button>
      <h2>{{ title }}</h2>
      <button
        v-if="card"
        type="button"
        class="btn-sec btn-mini"
        :title="t('Open the card of this thread')"
        @click="openCard"
      >
        {{ t('Open card') }}
      </button>
      <button
        v-if="canIgnore"
        type="button"
        class="btn-sec btn-mini"
        :title="
          t(
            'Ignore the question: a message goes to the chat, the agent will not wait for an answer; the chat goes to the archive',
          )
        "
        :disabled="busy"
        @click="ignore"
      >
        {{ t('Ignore') }}
      </button>
      <button
        v-if="canArchive"
        type="button"
        class="btn-sec btn-mini"
        :title="t('Archive the chat — restore it from the Archive window')"
        :disabled="busy"
        @click="archive"
      >
        {{ t('Archive') }}
      </button>
      <button type="button" class="icon-btn" :title="t('Close')" @click="emit('close')">✕</button>
    </header>
    <div ref="list" class="msgs">
      <MessageBubble
        v-for="(message, index) in thread.messages"
        :key="index"
        :message="message"
        :thread="thread.dir"
        :text="index === 0 ? intro : undefined"
      />
      <p v-if="fresh" class="chat-hint">
        {{ t('The general chat is not started yet: your first message begins it. Agents read it with viboard inbox.') }}
      </p>
    </div>
    <div v-if="quick" class="variants">
      <button v-for="variant in variants" :key="variant" type="button" class="btn-sec" @click="send(variant)">
        {{ variant }}
      </button>
    </div>
    <div v-if="canRestore" class="draft-restore">
      <button type="button" class="link-btn" @click="restoreDraft">{{ t('Restore draft') }}</button>
    </div>
    <!-- карточка 231: кому сообщение общего чата — всем или выбранным сессиям; тег виден у замка карточки -->
    <div v-if="general" class="chat-to">
      <span>{{ t('To:') }}</span>
      <button
        type="button"
        class="chip chip-toggle chip-label"
        :class="{ 'chip-on': to.length === 0 }"
        @click="to = []"
      >
        {{ t('everyone') }}
      </button>
      <button
        v-for="tag in agents"
        :key="tag"
        type="button"
        class="chip chip-toggle chip-label"
        :class="{ 'chip-on': to.includes(tag) }"
        @click="toggleTo(tag)"
      >
        {{ tag }}
      </button>
    </div>
    <div class="composer">
      <button type="button" class="icon-btn composer-attach" :title="t('Attach file')" @click="fileInput?.click()">
        📎
      </button>
      <input ref="fileInput" type="file" hidden @change="attach" />
      <textarea
        ref="input"
        v-model="draft"
        :placeholder="fresh ? t('The first message starts the general chat') : t('Message')"
        rows="1"
        @keydown="onKeydown"
        @input="typed"
      ></textarea>
      <button type="button" class="btn" :disabled="busy" @click="send(draft)">{{ t('Send') }}</button>
    </div>
  </div>
</template>
