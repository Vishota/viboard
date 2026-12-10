<script setup lang="ts">
// UD-68: окно временной копии — предложить закрыть работающую версию и заменить её. Не получилось — не молчать:
// сказать, что именно не вышло, как закрыть самому, и предложить повторить или пропустить.
import type { ReplaceResult } from '@core/types';
import { computed, inject, onMounted, ref } from 'vue';
import { api } from '../api';
import { t } from '../i18n';
import { closeModal, guardModal, MODAL_ID } from '../modal';
import { state } from '../store';
import ModalShell from './ModalShell.vue';

const props = defineProps<{ launcher?: string }>();
const modalId = inject(MODAL_ID, undefined);
const phase = ref<'ask' | 'work' | 'done' | 'fail'>('ask');
const failure = ref<ReplaceResult | null>(null);

const version = computed(() => state.value?.version ?? '');

/** Что не вышло и что делать самому; путь файла — отдельной строкой, его копируют. */
const problem = computed<string>(() => {
  const why = failure.value;
  const detail = why?.detail ?? '';
  switch (why?.reason) {
    case 'processes':
      return (why.pids ?? []).length > 0
        ? t(
            'The running viboard did not close — processes {pids} are still working. Close it yourself: Task Manager (Ctrl+Shift+Esc) → Details → end every viboard-desktop.exe, then press «Retry». If that closes this window too, run the file again.',
            { pids: (why.pids ?? []).join(', ') },
          )
        : t(
            'The program file in the install folder is busy, and no viboard process is there. Restart the computer and run the file again.',
          );
    case 'check':
      return t(
        'Could not find out whether viboard is running: {detail}. Close it yourself — Task Manager (Ctrl+Shift+Esc) → Details → end every viboard-desktop.exe — and run the file again.',
        { detail },
      );
    case 'start':
      return t('The installer file did not do its job: {detail}. Run it yourself.', { detail });
    default:
      return t('The installer finished, but the program is still the old one. Run the file again.');
  }
});

// пока идёт замена, окно не закрывается — крестиком, фоном и Esc: неудача не должна уйти незамеченной
function skip(): void {
  if (phase.value !== 'work') closeModal(modalId);
}

async function run(): Promise<void> {
  phase.value = 'work';
  try {
    const result = await api.replaceRun();
    failure.value = result.ok ? null : result;
    phase.value = result.ok ? 'done' : 'fail';
  } catch (error) {
    failure.value = { ok: false, reason: 'start', detail: error instanceof Error ? error.message : String(error) };
    phase.value = 'fail';
  }
}

onMounted(() => guardModal(modalId, () => Promise.resolve(phase.value !== 'work')));
</script>

<template>
  <ModalShell narrow @close="skip">
    <h3>{{ phase === 'fail' ? t('Not updated') : t('Update viboard') }}</h3>
    <template v-if="phase === 'ask'">
      <p class="confirm-text">
        {{
          t('Version {version} is ready. The running viboard will be closed — text not saved in its window is lost.', {
            version,
          })
        }}
      </p>
      <div class="actions">
        <span class="grow" />
        <button type="button" class="btn-sec" autofocus @click="skip">{{ t('Skip') }}</button>
        <button type="button" class="btn" @click="run">{{ t('Close and update') }}</button>
      </div>
    </template>
    <p v-else-if="phase === 'work'" class="confirm-text">
      {{ t('Closing the running viboard and installing the update… Windows may ask a question.') }}
    </p>
    <p v-else-if="phase === 'done'" class="confirm-text">
      {{ t('Done — viboard opens from the install folder.') }}
    </p>
    <template v-else>
      <p class="confirm-text">{{ problem }}</p>
      <p v-if="props.launcher" class="confirm-text">
        <code>{{ props.launcher }}</code>
      </p>
      <div class="actions">
        <span class="grow" />
        <button type="button" class="btn-sec" autofocus @click="skip">{{ t('Skip') }}</button>
        <button type="button" class="btn" @click="run">{{ t('Retry') }}</button>
      </div>
    </template>
  </ModalShell>
</template>
