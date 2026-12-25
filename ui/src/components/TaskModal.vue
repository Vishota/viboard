<script setup lang="ts">
import { inject } from 'vue';
import { MODAL_ID, closeModal, openModal } from '../modal';
import CardForm from './CardForm.vue';
import CardModal from './CardModal.vue';
import ModalShell from './ModalShell.vue';
import { t } from '../i18n';

const modalId = inject(MODAL_ID);
const emit = defineEmits<{ close: [] }>();
// Сохранено — закрываемся напрямую; крестик, фон, Esc и «Отмена» идут через стек окон:
// форма спрашивает владельца, есть что терять (карточка 190).
// Карточка 278: созданная карточка открывается — её не приходится искать на доске.
function created(name: string): void {
  closeModal(modalId);
  openModal(CardModal, { name });
}
</script>

<template>
  <ModalShell fill @close="emit('close')">
    <h3>{{ t('New task') }}</h3>
    <CardForm @close="emit('close')" @saved="created" />
  </ModalShell>
</template>
