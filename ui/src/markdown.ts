// Markdown для текстов агентов: заголовки, списки (в том числе вложенные), цитаты, код, таблицы, ссылки.
// Безопасно по построению: весь текст экранируется, разметка строится поверх экранированного,
// ссылками становятся только http(s) и mailto.

const ESCAPE: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/gu, (c) => ESCAPE[c] ?? c);

const SAFE_URL = /^(https?:\/\/[^\s<>"']+|mailto:[^\s<>"']+)$/iu;

/** Маркер стопки готовых фрагментов: символ закрытой области Unicode, в текстах не встречается. */
const MARK = '\uE000';
const UNMARK = new RegExp(`${MARK}(\\d+)${MARK}`, 'gu');

/** Готовые фрагменты HTML прячутся в стопку, чтобы дальнейшие правила не трогали их содержимое. */
interface Stash {
  html: string[];
}

const stash = (s: Stash, html: string): string => `${MARK}${s.html.push(html) - 1}${MARK}`;

const restore = (s: Stash, html: string): string =>
  html.replace(UNMARK, (_match, index: string) => s.html[Number(index)] ?? '');

const anchor = (url: string, label: string): string =>
  `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;

/** Адреса распознаются на сыром тексте — до экранирования, чтобы не экранировать их дважды. */
function linkify(raw: string, s: Stash): string {
  return (
    raw
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/gu, (match, label: string, url: string) =>
        SAFE_URL.test(url) ? stash(s, anchor(url, escapeHtml(label))) : match,
      )
      // маркер стопки в адрес не входит: «https://a.b`код`» — адрес до маркера
      .replace(/(^|[\s(])(https?:\/\/[^\s<)"'\uE000]+)/gu, (_match, before: string, url: string) =>
        stash(s, `${before}${anchor(url, escapeHtml(url))}`),
      )
  );
}

/** Жирный и курсив — уже на экранированном тексте. */
const emphasis = (escaped: string): string =>
  escaped
    .replace(/\*\*([^*\n]+)\*\*/gu, '<strong>$1</strong>')
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/gu, '<em>$1</em>')
    .replace(/(?<!\w)_([^_\n]+)_(?!\w)/gu, '<em>$1</em>');

/**
 * Строка без блочной структуры: код, ссылки, жирный, курсив. Код прячется первым — разметка и ссылки
 * не действуют внутри `…`; акценты идут последними, по всей строке: иначе акцент, внутри которого стоит
 * код («**текст `код` текст**»), рвался на части, и звёздочки оставались на экране (карточка 171).
 */
function inline(raw: string, s: Stash): string {
  const withCode = raw.replace(/(`[^`\n]+`)/gu, (code) => stash(s, `<code>${escapeHtml(code.slice(1, -1))}</code>`));
  return emphasis(escapeHtml(linkify(withCode, s)));
}

const cells = (row: string): string[] =>
  row
    .replace(/^\||\|$/gu, '')
    .split('|')
    .map((c) => c.trim());

/** Строка-разделитель таблицы: «|---|», «|:---:|», «|-|». */
const SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/u;
/** Пункт списка: отступ, маркер, текст. */
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/u;
const isOrdered = (marker: string): boolean => /^\d/u.test(marker);
const leadingSpaces = (line: string): number => line.length - line.trimStart().length;

/** Блок пункта списка: абзац (строки) или вложенный список (готовый html). */
type Block = { lines: string[] } | { html: string };

const htmlParagraph = (lines: string[], s: Stash): string => `<p>${lines.map((l) => inline(l, s)).join('<br>')}</p>`;

/** Пункт из одного абзаца — без <p>; из нескольких блоков — абзацы в <p>, вложенный список как есть. */
function renderItem(blocks: Block[], s: Stash): string {
  const only = blocks.length === 1 ? blocks[0] : undefined;
  if (only !== undefined && 'lines' in only) return only.lines.map((l) => inline(l, s)).join('<br>');
  return blocks.map((block) => ('lines' in block ? htmlParagraph(block.lines, s) : block.html)).join('');
}

/**
 * Список от строки start: пункты лежат на отступе base. Глубже — вложенный список или продолжение
 * пункта (его следующий абзац); без отступа сразу за строкой пункта — продолжение его абзаца.
 * Пустая строка кончает список, если дальше нет текста с отступом (карточка 171: варианты «а) …»
 * с отступом под нумерованным пунктом уходили в отдельный абзац и ломали список).
 */
function parseList(lines: string[], start: number, base: number, s: Stash): { html: string; next: number } {
  const first = ITEM.exec(lines[start] ?? '');
  const ordered = first !== null && isOrdered(first[2] ?? '');
  const items: Block[][] = [];
  let blocks: Block[] = [];
  let para: string[] = [];
  let open = false;
  let afterBlank = false;
  const closeParagraph = (): void => {
    if (para.length > 0) blocks.push({ lines: para });
    para = [];
  };
  const closeItem = (): void => {
    closeParagraph();
    if (open) items.push(blocks);
    blocks = [];
    open = false;
  };
  let i = start;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const indent = leadingSpaces(line);
    const trimmed = line.trim();
    if (trimmed === '') {
      let look = i + 1;
      while (look < lines.length && (lines[look] ?? '').trim() === '') look += 1;
      if (look >= lines.length || leadingSpaces(lines[look] ?? '') < base + 2) break;
      closeParagraph();
      i = look;
      afterBlank = true;
      continue;
    }
    if (indent < base) break; // мельче — это уже уровень родителя
    const item = ITEM.exec(line);
    if (item !== null && indent <= base + 1) {
      // другой вид маркера на этом уровне — уже другой список
      if (isOrdered(item[2] ?? '') !== ordered) break;
      closeItem();
      open = true;
      para.push(item[3] ?? '');
      i += 1;
      afterBlank = false;
      continue;
    }
    if (indent >= base + 2) {
      // после пустой строки — новый абзац пункта; сразу за строкой пункта — продолжение его абзаца
      if (item !== null || afterBlank) closeParagraph();
      if (item !== null) {
        const nested = parseList(lines, i, indent, s);
        blocks.push({ html: nested.html });
        i = nested.next;
      } else {
        para.push(trimmed);
        i += 1;
      }
      afterBlank = false;
      continue;
    }
    if (para.length > 0) {
      para.push(trimmed);
      i += 1;
      continue;
    }
    break;
  }
  closeItem();
  const tag = ordered ? 'ol' : 'ul';
  return {
    html: `<${tag}>${items.map((item) => `<li>${renderItem(item, s)}</li>`).join('')}</${tag}>`,
    next: i,
  };
}

/** Превращает markdown в безопасный HTML (результат пригоден для v-html). */
export function renderMarkdown(source: string): string {
  // табуляция в начале строки считается за четыре пробела: отступы списков и кода считаются одинаково
  const lines = source
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((l) => l.replace(/^\t+/gu, (tabs) => '    '.repeat(tabs.length)));
  const s: Stash = { html: [] };
  const out: string[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length === 0) return;
    out.push(`<p>${paragraph.map((l) => inline(l, s)).join('<br>')}</p>`);
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      flush();
      const code: string[] = [];
      while (i + 1 < lines.length && !(lines[i + 1] ?? '').trim().startsWith('```')) {
        code.push(lines[++i] ?? '');
      }
      i += 1; // закрывающий ```
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/u.exec(trimmed);
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      flush();
      const level = Math.min(6, heading[1].length + 1); // # во внешнем тексте — не h1 страницы
      out.push(`<h${level}>${inline(heading[2], s)}</h${level}>`);
      continue;
    }
    if (/^(?:-{3,}|\*{3,})$/u.test(trimmed)) {
      flush();
      out.push('<hr>');
      continue;
    }
    if (/^>\s?/u.test(trimmed)) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/u.test((lines[i] ?? '').trim())) {
        quote.push((lines[i] ?? '').trim().replace(/^>\s?/u, ''));
        i += 1;
      }
      i -= 1;
      out.push(`<blockquote>${quote.map((q) => `<p>${inline(q, s)}</p>`).join('')}</blockquote>`);
      continue;
    }
    const item = ITEM.exec(line);
    if (item !== null && leadingSpaces(line) <= 3) {
      flush();
      const list = parseList(lines, i, leadingSpaces(line), s);
      out.push(list.html);
      i = list.next - 1;
      continue;
    }
    // код с отступом в четыре пробела — после пустой строки или в начале текста
    if (/^ {4,}\S/u.test(line) && paragraph.length === 0 && (i === 0 || (lines[i - 1] ?? '').trim() === '')) {
      const code: string[] = [];
      while (i < lines.length && ((lines[i] ?? '').trim() === '' || /^ {4,}/u.test(lines[i] ?? ''))) {
        code.push((lines[i] ?? '').slice(4));
        i += 1;
      }
      while (code.length > 0 && (code.at(-1) ?? '').trim() === '') code.pop();
      if (code.length > 0) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      i -= 1;
      continue;
    }
    const next = (lines[i + 1] ?? '').trim();
    if (trimmed.startsWith('|') && next.includes('|') && SEPARATOR.test(next)) {
      flush();
      const head = cells(trimmed);
      i += 2; // строка-разделитель
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        rows.push(cells((lines[i] ?? '').trim()));
        i += 1;
      }
      i -= 1;
      const th = head.map((c) => `<th>${inline(c, s)}</th>`).join('');
      const tr = rows
        .map((row) => `<tr>${head.map((_h, n) => `<td>${inline(row[n] ?? '', s)}</td>`).join('')}</tr>`)
        .join('');
      out.push(`<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`);
      continue;
    }
    if (trimmed === '') {
      flush();
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return restore(s, out.join('\n'));
}
