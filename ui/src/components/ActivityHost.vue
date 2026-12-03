<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Change } from '../activity';
import { activity, now, onBoardState, pauseActivity, pushItems, resumeActivity, tickActivity } from '../activity';
import { t } from '../i18n';
import { openModal } from '../modal';
import { activeThread, chatOpen, state } from '../store';
import CardModal from './CardModal.vue';

// Карточка 060: внизу слева — что прямо сейчас происходит на доске. Свёрнуто: последнее уведомление и
// счётчик тех, что ещё висят; при hover стопка раскрывается, и время её останавливается.
const hovered = ref(false);

const live = computed(() => activity.value.filter((item) => item.expires > now.value));

/** Последняя секунда жизни — плавное исчезновение шагами по 100 мс: при hover картинка замирает. */
function fade(item: { expires: number }): string {
  const left = item.expires - now.value;
  return left >= 1000 ? '' : `fade-${Math.max(0, Math.ceil(left / 100))}`;
}

const hasTarget = (item: { cardName?: string; threadDir?: string }): boolean =>
  item.cardName !== undefined || item.threadDir !== undefined;

function enter(): void {
  hovered.value = true;
  pauseActivity();
}

function leave(): void {
  hovered.value = false;
  resumeActivity();
}

/** Клик по уведомлению открывает то, о чём оно: чат или карточку. */
function open(item: { cardName?: string; threadDir?: string }): void {
  if (item.threadDir !== undefined && state.value?.questions.some((q) => q.dir === item.threadDir)) {
    activeThread.value = item.threadDir;
    chatOpen.value = true;
    return;
  }
  if (item.cardName !== undefined && state.value?.cards.some((c) => c.name === item.cardName)) {
    openModal(CardModal, { name: item.cardName });
  }
}

/** Событие — одной строкой: кто и что сделал. Общий чат (без карточки) зовётся общим. */
function describe(event: Change): string {
  const tag = event.tag ?? '';
  const title = event.title;
  const general = event.cardId === '';
  const at = { tag, title, prev: event.prevTag ?? '', from: event.from ?? '', to: event.to ?? '' };
  switch (event.kind) {
    case 'take':
      return t('Agent {tag} took «{title}»', at);
    case 'takeover':
      return t('Agent {tag} took «{title}» over from {prev}', at);
    case 'review':
      return t('Agent {tag} sent «{title}» to review', at);
    case 'pass':
      return t('Agent {tag} accepted «{title}»', at);
    case 'fail':
      return t('Agent {tag} returned «{title}» with a finding', at);
    case 'verdict':
      return t('Agent {tag} left a verdict on «{title}»', at);
    case 'release':
      return t('Agent {tag} released «{title}»', at);
    case 'move':
      return t('«{title}»: {from} → {to}', at);
    case 'note':
      return event.entry === 'note'
        ? t('Agent {tag} left a note in «{title}»', at)
        : t('Agent {tag} left a record in «{title}»', at);
    case 'file':
      return t('A file was attached to «{title}»', at);
    case 'edit':
      return t('Card «{title}» was edited', at);
    case 'new':
      return t('New card «{title}» in {to}/', at);
    case 'gone':
      return t('Card «{title}» removed', at);
    case 'archived':
      return t('Card «{title}» archived', at);
    case 'unarchived':
      return t('Card «{title}» restored to {to}/', at);
    case 'thread-new':
      return general ? t('Agent {tag} asked a general question', at) : t('Agent {tag} asked about «{title}»', at);
    case 'thread-agent':
      if (general)
        return event.attachment
          ? t('Agent {tag} attached a file in the general chat', at)
          : t('Agent {tag} wrote in the general chat', at);
      return event.attachment
        ? t('Agent {tag} attached a file in «{title}»', at)
        : t('Agent {tag} wrote in «{title}»', at);
    case 'thread-owner':
      if (general)
        return event.attachment
          ? t('The owner attached a file in the general chat', at)
          : event.answered
            ? t('The owner answered in the general chat', at)
            : t('The owner wrote in the general chat', at);
      return event.attachment
        ? t('The owner attached a file in «{title}»', at)
        : event.answered
          ? t('The owner answered in «{title}»', at)
          : t('The owner wrote in «{title}»', at);
    case 'thread-archived':
      return general ? t('General chat archived') : t('Chat «{title}» archived', at);
    case 'thread-unarchived':
      return general ? t('General chat restored') : t('Chat «{title}» restored', at);
    case 'burst':
      return t('{n} changes on the board', { n: event.count ?? 0 });
  }
  return title;
}

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(tickActivity, 250);
});
onBeforeUnmount(() => {
  if (timer !== undefined) clearInterval(timer);
});

watch(state, (next, prev) => {
  if (next === null) return;
  const events = onBoardState(prev ?? null, next);
  if (events.length > 0) {
    pushItems(events.map((event) => ({ text: describe(event), cardName: event.cardName, threadDir: event.threadDir })));
  }
});
</script>

<template>
  <div v-if="live.length > 0" class="activity" aria-live="polite" @mouseenter="enter" @mouseleave="leave">
    <component
      :is="hasTarget(item) ? 'button' : 'div'"
      v-for="(item, index) in live"
      v-show="hovered || index === 0"
      :key="item.id"
      v-bind="hasTarget(item) ? { type: 'button' } : {}"
      class="activity-item"
      :class="fade(item)"
      :title="item.text"
      @click="open(item)"
    >
      <span class="activity-text">{{ item.text }}</span>
      <span v-if="!hovered && index === 0 && live.length > 1" class="activity-more">
        {{ t('+{n} more', { n: live.length - 1 }) }}
      </span>
    </component>
  </div>
</template>
