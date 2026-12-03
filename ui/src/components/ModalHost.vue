<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { closeModal, modals, type ModalItem } from '../modal';
import ModalFrame from './ModalFrame.vue';

/** Esc закрывает только верхнее окно — обработчик один на весь стек; идёт тем же путём, что и крестик. */
function onKey(event: KeyboardEvent): void {
  const top = modals.at(-1);
  if (event.key !== 'Escape' || top === undefined) return;
  event.preventDefault();
  void onClose(top);
}

/**
 * close — окно просит закрыть себя (крестик, фон, Esc). Охраняемое окно сначала спрашивает владельца
 * (карточка 190: несохранённая форма); «нет» — окно остаётся. onClose — продолжение после закрытия.
 */
async function onClose(item: ModalItem): Promise<void> {
  if (item.mayClose !== undefined && !(await item.mayClose())) return;
  closeModal(item.id);
  const after = item.props.onClose;
  if (typeof after === 'function') (after as () => void)();
}

/** done — ответ диалога тому, кто его открыл (см. confirmDialog). */
function onDone(item: ModalItem, value: unknown): void {
  const answer = item.props.onDone;
  if (typeof answer === 'function') (answer as (v: unknown) => void)(value);
  closeModal(item.id);
}

onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey);
  modals.splice(0); // окна переживают размонтирование приложения только вместе с ним
});
</script>

<template>
  <ModalFrame
    v-for="item in modals"
    :key="item.id"
    :item="item"
    @close="onClose(item)"
    @done="(value: unknown) => onDone(item, value)"
  />
</template>
