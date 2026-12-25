<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, shallowRef, ref } from 'vue';
import { api } from '../api';
import { state, sync } from '../store';
import LabelChip from './LabelChip.vue';
import { t } from '../i18n';
import { confirmDialog, guardModal, MODAL_ID, toast } from '../modal';

/** Карточка в режиме правки; без неё — создание новой. */
const props = defineProps<{
  card?: { name: string; title: string; body: string; project: string; priority: number; labels?: string[] };
}>();
/** `saved` — с именем папки карточки: созданная открывается (карточка 278). */
const emit = defineEmits<{ close: []; saved: [name: string] }>();
const modalId = inject(MODAL_ID, undefined); // вне стека окон (тест) — охранять нечего

const LAST_PROJECT = 'viboard.lastProject';
const PRIORITIES = [1, 2, 3, 4, 5] as const;

const projects = computed(() => state.value?.projects ?? []);

function initialProject(): string {
  if (props.card) return props.card.project;
  let remembered: string | null = null;
  try {
    remembered = localStorage.getItem(LAST_PROJECT);
  } catch {
    /* хранилище недоступно — берём первый проект */
  }
  return projects.value.find((p) => p.id === remembered)?.id ?? projects.value[0]?.id ?? '';
}

const title = ref(props.card?.title ?? '');
const body = ref(props.card?.body ?? '');
const project = ref(initialProject());
const priority = ref(props.card?.priority ?? 3);

/** Карточка 059: ярлыки — известые переключаются, новое имя добавляется; сохраняются во frontmatter карточки. */
const labels = ref<string[]>([...(props.card?.labels ?? [])]);
const newLabel = ref('');
const knownLabels = computed(() => state.value?.labels ?? []);
const LABEL_NAME = /^[a-z0-9][a-z0-9._-]{0,31}$/;
/** Известные ярлыки доски и уже стоящие на карточке — без повторов. */
const labelChoices = computed(() => [...new Set([...knownLabels.value, ...labels.value])]);
function toggleLabel(name: string): void {
  labels.value = labels.value.includes(name) ? labels.value.filter((l) => l !== name) : [...labels.value, name];
}
function addLabel(): void {
  const name = newLabel.value.trim().toLowerCase();
  if (!LABEL_NAME.test(name)) return;
  if (!labels.value.includes(name)) labels.value = [...labels.value, name];
  newLabel.value = '';
}

const addingProject = ref(false);
const projectName = ref('');
const projectPath = ref('');

const error = ref('');
const busy = ref(false);
const editing = computed(() => props.card !== undefined);

/** Карточка 187: скриншот из буфера (Ctrl+V) — вкладывается при сохранении: новой карточки ещё нет, а правку можно отменить. */
interface Shot {
  file: File;
  name: string;
  url: string;
}
/** Список заменяется целиком (shallowRef): файл остаётся тем же объектом и уходит в запрос как есть. */
const shots = shallowRef<Shot[]>([]);
const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
};

/** Имя по времени вставки; снятые за одну секунду различаются номером. */
function shotName(type: string, list: Shot[]): string {
  const now = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const ext = EXT[type] ?? 'png';
  let name = `screenshot-${stamp}.${ext}`;
  for (let n = 2; list.some((s) => s.name === name); n++) name = `screenshot-${stamp}-${n}.${ext}`;
  return name;
}

/** Текст вставляется как обычно; снимки из того же буфера — в превью. */
function onPaste(event: ClipboardEvent): void {
  const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  if (files.length === 0) return;
  if (files.some((f) => f.size > 20 * 1048576)) toast(t('File is larger than 20 MB'));
  let list = shots.value;
  for (const file of files) {
    if (file.size > 20 * 1048576) continue;
    list = [...list, { file, name: shotName(file.type, list), url: URL.createObjectURL(file) }];
  }
  shots.value = list;
}

function removeShot(shot: Shot): void {
  URL.revokeObjectURL(shot.url);
  shots.value = shots.value.filter((s) => s !== shot);
}
onBeforeUnmount(() => shots.value.forEach((s) => URL.revokeObjectURL(s.url)));

/**
 * Карточка 190: закрыть окно — потерять написанное. Есть что терять: при создании — написанное и вставленное
 * (выбор проекта и приоритета по умолчанию не в счёт), при правке — любое отличие от карточки.
 */
const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const dirty = computed(() => {
  const card = props.card;
  const typed =
    shots.value.length > 0 ||
    newLabel.value.trim() !== '' ||
    projectName.value.trim() !== '' ||
    projectPath.value.trim() !== '';
  if (card === undefined) return typed || title.value.trim() !== '' || body.value.trim() !== '';
  return (
    typed ||
    title.value !== card.title ||
    body.value !== card.body ||
    project.value !== card.project ||
    priority.value !== card.priority ||
    !same(labels.value, [...(card.labels ?? [])])
  );
});

let released = false; // владелец уже сказал «не сохранять» — повторно не спрашиваем
/** «да» — окно можно закрывать. Спрашивает крестик, фон и Esc (через стек окон) и кнопка «Отмена». */
async function mayDiscard(): Promise<boolean> {
  if (busy.value) return false; // сохранение в полёте — окно не отпускать
  if (released || !dirty.value) return true;
  released = await confirmDialog({
    title: t('Close without saving?'),
    message: editing.value
      ? t('The changes are not saved. The card stays as it was.')
      : t('The card is not created. What you have typed and pasted here will be lost.'),
    confirmLabel: t('Discard'),
  });
  return released;
}
onMounted(() => guardModal(modalId, mayDiscard));
onBeforeUnmount(() => guardModal(modalId, undefined));

async function cancel(): Promise<void> {
  if (await mayDiscard()) emit('close');
}

/** По одному; ошибка одного снимка не мешает остальным — о числе неудачных сказано тостом. */
async function attachShots(cardName: string): Promise<void> {
  let failed = 0;
  for (const shot of shots.value) {
    try {
      await api.attachCard(cardName, shot.file, shot.name);
    } catch {
      failed++;
    }
  }
  if (failed > 0) toast(t('{n} screenshot(s) not attached', { n: failed }));
}

async function submit(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    let projectId = project.value;
    if (addingProject.value) {
      projectId = (await api.addProject({ name: projectName.value, path: projectPath.value })).project.id;
    }
    const fields = {
      title: title.value,
      body: body.value,
      project: projectId,
      priority: priority.value,
      labels: labels.value,
    };
    // имя папки — из ответа: при смене проекта она переименовывается
    const savedCard = props.card
      ? (await api.editCard({ name: props.card.name, ...fields })).card
      : (await api.createCard(fields)).card;
    await attachShots(savedCard.name);
    try {
      localStorage.setItem(LAST_PROJECT, projectId);
    } catch {
      /* без запоминания проекта тоже работает */
    }
    await sync();
    emit('saved', savedCard.name);
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="card-form" @submit.prevent="submit" @paste="onPaste">
    <div class="field">
      <label for="task-title">{{ t('Title') }}</label>
      <input id="task-title" v-model="title" name="title" required maxlength="200" autofocus />
    </div>
    <div class="field">
      <label for="task-project">{{ t('Project') }}</label>
      <div class="row">
        <select id="task-project" v-model="project" name="project" required :disabled="addingProject">
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <button type="button" class="btn-sec btn-mini" @click="addingProject = !addingProject">
          {{ addingProject ? t('Cancel') : t('New project') }}
        </button>
      </div>
    </div>
    <template v-if="addingProject">
      <div class="field">
        <label for="project-name">{{ t('Project name') }}</label>
        <input id="project-name" v-model="projectName" name="projectName" required />
      </div>
      <div class="field">
        <label for="project-path">{{ t('Project folder') }}</label>
        <input id="project-path" v-model="projectPath" name="projectPath" placeholder="C:\projects\my-app" />
      </div>
    </template>
    <div class="field">
      <span>{{ t('Priority') }}</span>
      <div class="segment">
        <label v-for="n in PRIORITIES" :key="n">
          <input v-model="priority" type="radio" name="priority" :value="n" />
          <span>{{ n }}</span>
        </label>
      </div>
    </div>
    <div class="field">
      <span>{{ t('Labels') }}</span>
      <div class="chips">
        <LabelChip
          v-for="name in labelChoices"
          :key="name"
          :name="name"
          :on="labels.includes(name)"
          toggle
          @toggle="toggleLabel"
        />
      </div>
      <div class="row label-new">
        <input
          v-model="newLabel"
          name="newLabel"
          maxlength="32"
          :placeholder="t('new label, for example v0.2.0')"
          @keydown.enter.prevent="addLabel"
        />
        <button type="button" class="btn-sec btn-mini" @click="addLabel">{{ t('Add label') }}</button>
      </div>
    </div>
    <!-- карточка 279: описание занимает всё, что осталось от окна, — уголка ручного ресайза нет -->
    <div class="field field-grow">
      <label for="task-body">{{ t('Description') }}</label>
      <textarea id="task-body" v-model="body" name="body" required rows="7"></textarea>
      <span class="hint">{{ t('Paste a screenshot with Ctrl+V') }}</span>
    </div>
    <div v-if="shots.length > 0" class="field">
      <span>{{ t('Screenshots are attached on save') }}</span>
      <div class="shots">
        <figure v-for="shot in shots" :key="shot.url" class="shot">
          <img :src="shot.url" :alt="shot.name" />
          <button type="button" :aria-label="t('Remove')" :title="t('Remove')" @click="removeShot(shot)">×</button>
        </figure>
      </div>
    </div>
    <p v-if="error !== ''" class="form-error">{{ error }}</p>
    <div class="actions">
      <span class="grow" />
      <button type="button" class="btn-sec" @click="cancel">{{ t('Cancel') }}</button>
      <button type="submit" class="btn" :disabled="busy">{{ editing ? t('Save') : t('Create') }}</button>
    </div>
  </form>
</template>
