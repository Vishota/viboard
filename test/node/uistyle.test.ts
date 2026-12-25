import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync(new URL('../../ui/src/style.css', import.meta.url), 'utf8');

// Слово владельца (26.11): текст задания агента вылезал за окно. happy-dom не применяет стили к computed style,
// поэтому договор проверяем в самой таблице стилей.
it('окно «Агент»: текст задания переносится — у pre внутри окна pre-wrap и overflow-wrap', () => {
  expect(css).toMatch(/\.modal pre\s*\{[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere;/u);
});

// Карточка 175 (найдено владельцем вживую): при длинном заголовке чата плашка проекта сжималась до «Vis…».
it('список чатов: плашка проекта не сжимается — место уступает заголовок', () => {
  expect(css).toMatch(/\.thread-top \.chip\s*\{[^}]*flex: 0 0 auto;[^}]*max-width: 50%;/u);
});

// Карточка 279: уголка ручного ресайза нет нигде; окно с формой карточки — во всю высоту экрана, описание занимает остаток.
it('textarea без уголка ресайза; окно формы во всю высоту; у поля чата нет потолка 140px', () => {
  expect(css).toMatch(/^textarea\s*\{[^}]*resize: none;/mu);
  expect(css).not.toMatch(/resize:\s*(vertical|horizontal|both)/u);
  expect(css).not.toContain('max-height: 140px'); // потолок поля чата ставит ThreadView — по панели
  // подложка: поле сверху и снизу — переменной; на узком экране меньше, окно всё равно ровно в экран
  expect(css).toMatch(/\.overlay\s*\{[^}]*--overlay-pad: 40px;[^}]*padding: var\(--overlay-pad\) 14px;/u);
  expect(css).toMatch(/\.overlay\s*\{[^}]*--overlay-pad: 12px;/u);
  expect(css).toMatch(/\.modal-fill\s*\{[^}]*height: calc\(100dvh - 2 \* var\(--overlay-pad\)\);/u);
  expect(css).toMatch(/\.card-form\s*\{[^}]*flex: 1 0 auto;/u);
  expect(css).toMatch(/\.card-form \.field-grow\s*\{[^}]*flex: 1 1 auto;[^}]*min-height: 0;/u);
  // найдено вживую: без минимума сообщений длинное поле выталкивало кнопку «Отправить» за край панели
  expect(css).toMatch(/\.msgs\s*\{[^}]*min-height: 96px;/u);
});
