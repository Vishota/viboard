import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import AppHeader from '../../ui/src/components/AppHeader.vue';
import AuthGate from '../../ui/src/components/AuthGate.vue';

// UD-69: клик по имени viboard открывает страницу проекта — всегда, и на экране входа.

const PAGE = 'https://vishota.com/projects/viboard';

describe('имя viboard (UD-69)', () => {
  it('в шапке и на экране входа — ссылка на страницу проекта, в новой вкладке', () => {
    for (const component of [AppHeader, AuthGate]) {
      const wrapper = mount(component, { attachTo: document.body });
      const link = wrapper.find('a.brand');
      expect(link.attributes('href'), `${component.__name}`).toBe(PAGE);
      expect(link.attributes('target')).toBe('_blank');
      expect(link.attributes('rel')).toBe('noopener');
      wrapper.unmount();
    }
  });
});
