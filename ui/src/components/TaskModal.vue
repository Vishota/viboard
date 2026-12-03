<script setup lang="ts">
import { inject } from 'vue';
import { MODAL_ID, closeModal } from '../modal';
import CardForm from './CardForm.vue';
import ModalShell from './ModalShell.vue';
import { t } from '../i18n';

const modalId = inject(MODAL_ID);
const emit = defineEmits<{ close: [] }>();
// Сохранено — закрываемся напрямую; крестик, фон, Esc и «Отмена» идут через стек окон:
// форма спрашивает владельца, есть что терять (карточка 190).
const close = (): void => closeModal(modalId);
</script>

<template>
  <ModalShell @close="emit('close')">
    <h3>{{ t('New task') }}</h3>
    <CardForm @close="emit('close')" @saved="close" />
  </ModalShell>
</template>
