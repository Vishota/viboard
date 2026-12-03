import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

// Два проекта: узел (ядро, сервер) — без DOM; UI (Vue-компоненты) — happy-dom.
// profile.ts: профиль узла в тестах — временный, настоящий не трогается.
export default defineConfig({
  plugins: [vue()],
  test: {
    projects: [
      {
        test: {
          name: 'node',
          include: ['test/node/**/*.test.ts'],
          environment: 'node',
          setupFiles: ['./test/node/profile.ts'],
        },
      },
      { test: { name: 'ui', include: ['test/ui/**/*.test.ts'], environment: 'happy-dom' } },
    ],
  },
});
