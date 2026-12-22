import { expect, test, vi } from 'vitest';
import { pageLinker } from './pageLink';

const click = (over: Partial<{ button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, preventDefault: vi.fn(), ...over });

test('takes the address from the host, which knows its own origin', () => {
  const ui = { link: vi.fn((p: string) => ({ href: `https://eu.owox.test${p}`, onClick: () => undefined })), openExternal: vi.fn(async () => undefined) };
  expect(pageLinker(ui)('/ui/p1/data-marts/m1').href).toBe('https://eu.owox.test/ui/p1/data-marts/m1');
});

test('falls back to the origin the Data Flow plugin uses when the host cannot say', () => {
  expect(pageLinker({ link: () => undefined, openExternal: async () => undefined })('/ui/p1/data-marts/m1').href).toBe('https://app.owox.com/ui/p1/data-marts/m1');
  expect(pageLinker(undefined)('/ui/p1/data-marts/m1').href).toBe('https://app.owox.com/ui/p1/data-marts/m1');
});

test('a plain click is taken over and opens a new tab through the host', () => {
  const openExternal = vi.fn(async () => undefined);
  const link = pageLinker({ openExternal })('/ui/p1/data-marts/m1');
  const e = click();
  link.onClick(e);
  expect(e.preventDefault).toHaveBeenCalled();
  expect(openExternal).toHaveBeenCalledWith('https://app.owox.com/ui/p1/data-marts/m1');
});

test('a modified click or another button is left to the browser', () => {
  const openExternal = vi.fn(async () => undefined);
  const link = pageLinker({ openExternal })('/ui/p1/data-marts/m1');
  for (const over of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) {
    const e = click(over);
    link.onClick(e);
    expect(e.preventDefault).not.toHaveBeenCalled();
  }
  expect(openExternal).not.toHaveBeenCalled();
});

test('on a host without openExternal the anchor opens itself', () => {
  const e = click();
  pageLinker({})('/ui/p1/data-marts/m1').onClick(e);
  expect(e.preventDefault).not.toHaveBeenCalled();
});
