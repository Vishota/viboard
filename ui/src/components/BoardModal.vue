<script setup lang="ts">
// Карточка 047: где доска, какая папка default, перенос в другую папку.
// Карточка 181: окно зовётся «Настройки» — здесь же автозапуск при входе в систему.
import { computed, inject, onUnmounted, ref } from 'vue';
import type { AutostartState, TelegramState } from '@core/types';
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

/** Карточка 186 (UD-65): уведомления чатов идут в Telegram через visendx; токен вводится только на запись. */
const telegram = ref<TelegramState | null>(null);
/** Отказ включения — пока владелец не попробует снова; ошибка наблюдателя приходит с сервера. */
const toggleError = ref('');
const token = ref('');
const chatId = ref('');
const tokenNote = ref('');
/** Запись под формой токена — ошибка, а не подсказка. */
const tokenFailed = ref(false);
const loadTelegram = (): void => {
  void api.telegram().then((value) => {
    telegram.value = value;
  }); // не ответило — остаётся прежнее состояние
};
loadTelegram();
// «Не отправлено» гаснет на сервере само — следующая запись ушла; окно сверяется, пока открыто
const telegramWatch = setInterval(loadTelegram, 5000);
onUnmounted(() => clearInterval(telegramWatch));
const notSent = computed(() => (toggleError.value !== '' ? toggleError.value : (telegram.value?.lastError ?? null)));

/** Причина отказа — рядом с действием, а не внизу окна: забираем её из общего `error`. */
function takeError(): string {
  const message = error.value;
  error.value = '';
  return message;
}

async function toggleTelegram(event: Event): Promise<void> {
  toggleError.value = '';
  const changed = await flip(
    event,
    api.telegramSet,
    (result) => {
      telegram.value = result;
    },
    () => telegram.value?.on === true,
  );
  if (!changed) toggleError.value = takeError(); // visendx не установлена, токен неверен…
}

async function passToken(): Promise<void> {
  const secret = token.value.trim();
  const chat = chatId.value.trim();
  token.value = ''; // поле пустеет сразу: токен не задерживается в форме
  if (secret === '') return;
  // без chat id visendx ждёт /start в Telegram — до двух минут; окно не должно молчать всё это время
  tokenFailed.value = false;
  tokenNote.value =
    chat === ''
      ? t('Open Telegram and send /start to the bot — visendx is waiting for it (up to 2 minutes).')
      : t('Passing the token to visendx…');
  let passed = false;
  await run(api.telegramToken(secret, chat), (result) => {
    passed = true;
    telegram.value = result;
    tokenNote.value = t('The token is passed to visendx.');
  });
  if (!passed) {
    tokenFailed.value = true;
    tokenNote.value = t('Not passed: {error}', { error: takeError() });
  }
}

function toggleAutostart(event: Event): void {
  void flip(
    event,
    api.autostartSet,
    (result) => {
      autostart.value = result;
    },
    () => autostart.value?.on === true,
  );
}

/**
 * Галочка — только представление состояния сервера: привязка `:checked` односторонняя и не возвращает её,
 * если сервер отказал (найдено тестом, карточка 186). Отказ — галочка честно встаёт обратно.
 */
async function flip<T>(
  event: Event,
  request: (on: boolean) => Promise<T>,
  done: (result: T) => void,
  current: () => boolean,
): Promise<boolean> {
  const input = event.target instanceof HTMLInputElement ? event.target : null;
  const on = input?.checked === true;
  let changed = false;
  await run(request(on), (result) => {
    changed = true;
    done(result);
  });
  if (!changed && input !== null) input.checked = current();
  return changed;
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

    <h4 class="agent-heading">{{ t('Telegram') }}</h4>
    <div class="row sync-toggles">
      <label>
        <input
          type="checkbox"
          :checked="telegram?.on === true"
          :disabled="busy || telegram === null"
          @change="toggleTelegram"
        />
        {{ t('Send new agent messages from the chats to Telegram') }}
      </label>
    </div>
    <p v-if="notSent !== null" class="board-hint">{{ t('Not sent: {error}', { error: notSent }) }}</p>
    <p class="board-hint">
      {{
        t('Goes through the visendx command. viboard does not store the token: type it once — it is passed to visendx.')
      }}
    </p>
    <form class="row" @submit.prevent="passToken">
      <input
        v-model="token"
        name="telegram-token"
        type="password"
        autocomplete="off"
        :placeholder="t('Bot token — write-only')"
        :disabled="busy"
      />
      <input v-model="chatId" name="telegram-chat" :placeholder="t('Chat id (optional)')" :disabled="busy" />
      <button type="submit" class="btn-sec" :disabled="busy || token.trim() === ''">
        {{ t('Pass to visendx') }}
      </button>
    </form>
    <p v-if="tokenNote !== ''" class="board-hint" :class="{ 'form-error': tokenFailed }">{{ tokenNote }}</p>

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
