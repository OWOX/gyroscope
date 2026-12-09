import { afterEach, describe, expect, it } from 'vitest';
import { followTheme } from './theme';

type Theme = 'light' | 'dark';

function fakeHost(theme: Theme) {
  const listeners = new Set<(t: Theme) => void>();
  return {
    theme,
    onThemeChange: (l: (t: Theme) => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    switchTo: (t: Theme) => listeners.forEach((l) => l(t)),
  };
}

const isDark = () => document.documentElement.classList.contains('dark');

describe('followTheme', () => {
  afterEach(() => document.documentElement.classList.remove('dark'));

  it('applies the theme at start', () => {
    followTheme(fakeHost('dark'));
    expect(isDark()).toBe(true);
  });

  it('follows a switch without a reload', () => {
    const host = fakeHost('light');
    followTheme(host);
    expect(isDark()).toBe(false);
    host.switchTo('dark');
    expect(isDark()).toBe(true);
    host.switchTo('light');
    expect(isDark()).toBe(false);
  });

  it('stops following once unsubscribed', () => {
    const host = fakeHost('light');
    followTheme(host)();
    host.switchTo('dark');
    expect(isDark()).toBe(false);
  });
});
