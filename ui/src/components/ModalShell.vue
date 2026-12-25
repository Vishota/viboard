<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { t } from '../i18n';

/** Оболочка модального окна: подложка, фокус на первый элемент с autofocus. Esc обрабатывает ModalHost.
 * `fill` — окно во всю высоту экрана (карточка 279): форму внутри разбирает style.css. */
withDefaults(defineProps<{ narrow?: boolean; fill?: boolean }>(), { narrow: false, fill: false });

const emit = defineEmits<{ close: [] }>();
const panel = ref<HTMLElement | null>(null);

function onBackdrop(event: MouseEvent): void {
  if (event.target === event.currentTarget) emit('close');
}

onMounted(() => {
  (panel.value?.querySelector<HTMLElement>('[autofocus]') ?? panel.value)?.focus();
});

onBeforeUnmount(() => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
});
</script>

<template>
  <div class="overlay" @mousedown="onBackdrop">
    <div
      ref="panel"
      class="modal"
      :class="{ 'modal-narrow': narrow, 'modal-fill': fill }"
      tabindex="-1"
      role="dialog"
      aria-modal="true"
    >
      <button type="button" class="icon-btn modal-close" :title="t('Close')" @click="emit('close')">✕</button>
      <slot />
    </div>
  </div>
</template>
