// Профиль viboard в тестах узла — всегда временный: настоящий (~/.viboard) тесты не читают и не трогают.
// Иначе сервер, поднятый тестом, взял бы из настоящего config.json настройку (например, telegram: true)
// и писал бы в настоящий профиль — а то и уведомлял бы владельца.

import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const guard = join(tmpdir(), `viboard-test-home-${String(process.pid)}`);
if (process.env.VIBOARD_HOME === undefined) {
  process.env.VIBOARD_HOME = guard;
  process.on('exit', () => {
    try {
      rmSync(guard, { recursive: true, force: true });
    } catch {
      /* пустая папка во временных — не беда */
    }
  });
}
