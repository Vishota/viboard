import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { oneCard, summaryOf } from '../../src/core/board.js';
import { createCard, note } from '../../src/core/ops.js';
import { PROTOCOL_DIR } from '../../src/core/paths.js';
import { initBoard } from '../../src/core/setup.js';

// Карточка 060: лента событий узнаёт, кто оставил запись, из сводки карточки — без чтения самих записей.
describe('сводка карточки: последняя запись лога', () => {
  const root = mkdtempSync(join(tmpdir(), 'viboard-summary-'));
  const board = join(root, 'board');

  it('без записей — null; дальше — время, тег и тип из имени последнего файла', async () => {
    await initBoard({
      board,
      project: { name: 'T', path: root },
      protocolDir: PROTOCOL_DIR,
      version: '0.1.0-test',
      noGit: true,
    });
    const card = createCard(board, { project: 't', title: 'Summary', body: 'text' });
    expect(summaryOf(oneCard(board, card.id)).lastEntry).toBeNull();
    note(board, card.id, 'aaaa1111', 'first', { now: new Date('2026-12-03T10:00:00Z') });
    expect(summaryOf(oneCard(board, card.id)).lastEntry).toEqual({
      time: '2026-12-03T100000Z',
      tag: 'aaaa1111',
      type: 'note',
    });
    note(board, card.id, 'bbbb2222', 'second', { now: new Date('2026-12-03T10:01:00Z') });
    expect(summaryOf(oneCard(board, card.id)).lastEntry).toEqual({
      time: '2026-12-03T100100Z',
      tag: 'bbbb2222',
      type: 'note',
    });
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));
});
