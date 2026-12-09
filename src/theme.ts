import type { PluginContext } from '@owox/plugin-sdk';

type Theme = PluginContext['theme'];

const apply = (theme: Theme) => document.documentElement.classList.toggle('dark', theme === 'dark');

/** Applies the host theme now and on each change, so the page follows the member's or the OS's switch without a reload. */
export function followTheme(ctx: Pick<PluginContext, 'theme' | 'onThemeChange'>): () => void {
  apply(ctx.theme);
  return ctx.onThemeChange(apply);
}
