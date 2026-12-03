<script setup lang="ts">
// Карточка 047: где доска, какая папка default, перенос в другую папку.
// Карточка 181: окно зовётся «Настройки» — здесь же автозапуск при входе в систему.
import { computed, inject, ref } from 'vue';
import type { AutostartState } from '@core/types';
import { api } from '../api';
import { MODAL_ID, closeModal, confirmDialog, toast } from '../modal';
import { state, sync } from '../store';
import ModalShell from './ModalShell.vue';
import SyncPanel from './SyncPanel.vue';
import { t } from '../i18n';

const modalId = inject(MODAL_ID);

const info = computed(() => state.value?.board);
const target = ref('');
const error = ref('');
const busy = ref(false);
/** Сервер отказал из-за замков: предлагаем перенос силой — с честным предупреждением. */
const lockRefused = ref(false);

/** Карточка 181: автозапуск — состояние системы, спрашивается при открытии окна. */
const autostart = ref<AutostartState | null>(null);
void api.autostart().then(
  (value) => {
    autostart.value = value;
  },
  () => {
    autostart.value = { available: false, on: null };
  },
);

function toggleAutostart(event: Event): void {
  const on = event.target instanceof HTMLInputElement ? event.target.checked : false;
  void run(api.autostartSet(on), (result) => {
    autostart.value = result;
  });
}

async function run<T>(request: Promise<T>, done?: (result: T) => void): Promise<void> {
  busy.value = true;
  error.value = '';
  lockRefused.value = false;
  try {
    const result = await request;
    await sync();
    done?.(result);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
    lockRefused.value = error.value.includes('agents are working');
  } finally {
    busy.value = false;
  }
}

function makeDefault(): void {
  void run(api.boardDefault(), () => toast(t('This board is now the default'), 'ok'));
}

async function move(force: boolean): Promise<void> {
  const path = target.value.trim();
  if (path === '') {
    error.value = t('Enter the new folder');
    return;
  }
  const ok = await confirmDialog({
    title: t('Move the board'),
    message: t(
      'The board moves to {path}. Agents working on it now read files from the old folder — stop them first.',
      { path },
    ),
    confirmLabel: t('Move'),
  });
  if (!ok) return;
  await run(api.boardMigrate(path, force), (result) => {
    closeModal(modalId);
    toast(t('Board moved to {path}', { path: result.to }), 'ok');
    if (result.leftBehind.length > 0) {
      toast(
        t('{count} files are left in the old folder — close the program that holds them and delete {path}', {
          count: result.leftBehind.length,
          path: result.from,
        }),
      );
    }
    if (!result.defaultChanged) toast(t('The default board is unchanged: {path}', { path: result.defaultPath }), 'ok');
  });
}
</script>

<template>
  <ModalShell @close="closeModal(modalId)">
    <h3>{{ t('Settings') }}</h3>
    <h4 class="agent-heading">{{ t('Board') }}</h4>
    <div v-if="info" class="board-facts">
      <span>{{ t('Folder') }}</span>
      <code>{{ info.path }}</code>
      <span>{{ t('Default') }}</span>
      <code>{{ info.defaultPath }}</code>
    </div>
    <p v-if="info && !info.isDefault" class="board-hint">
      {{ t('«viboard» without arguments opens the default folder, not this one.') }}
    </p>
    <button v-if="info && !info.isDefault" type="button" class="btn-sec" :disabled="busy" @click="makeDefault">
      {{ t('Use this board as the default') }}
    </button>

    <h4 class="agent-heading">{{ t('Autostart') }}</h4>
    <div class="row sync-toggles">
      <label>
        <input
          type="checkbox"
          :checked="autostart?.on === true"
          :disabled="busy || autostart?.available !== true"
          @change="toggleAutostart"
        />
        {{ t('Open viboard when I sign in to the system') }}
      </label>
    </div>
    <p v-if="autostart && !autostart.available" class="board-hint">
      {{ t('Available in the desktop app.') }}
    </p>

    <h4 class="agent-heading">{{ t('Move to another folder') }}</h4>
    <div class="row">
      <input v-model="target" name="board-path" placeholder="C:\boards\my-board" :disabled="busy" />
      <button type="button" class="btn-sec" :disabled="busy" @click="move(false)">{{ t('Move') }}</button>
    </div>
    <button v-if="lockRefused" type="button" class="btn-danger" :disabled="busy" @click="move(true)">
      {{ t('Move anyway — working agents keep reading the old folder') }}
    </button>
    <p v-if="error !== ''" class="form-error">{{ error }}</p>
    <SyncPanel />
  </ModalShell>
</template>
