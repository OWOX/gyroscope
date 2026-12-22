import { expect, test, vi } from 'vitest';
import { pageLinker } from './pageLink';

const click = (over: Partial<{ button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, defaultPrevented: false, preventDefault: vi.fn(), ...over });
const PATH = '/ui/p1/data-marts/m1/overview';

test('takes the address from the host, which knows its own origin', () => {
  const ui = { link: vi.fn((p: string) => ({ href: `https://eu.owox.test${p}`, onClick: () => undefined })), openExternal: vi.fn(async () => undefined) };
  expect(pageLinker(ui)(PATH).href).toBe(`https://eu.owox.test${PATH}`);
});

test('without a link from the host it uses the app origin of the context, and only then the Data Flow plugin origin', () => {
  expect(pageLinker({ link: () => undefined }, 'https://eu.owox.test')(PATH).href).toBe(`https://eu.owox.test${PATH}`);
  expect(pageLinker({ link: () => undefined }, undefined)(PATH).href).toBe(`https://app.owox.com${PATH}`);
  expect(pageLinker(undefined)(PATH).href).toBe(`https://app.owox.com${PATH}`);
});

test('an https page opens in a new tab through the host, for every primary click whatever the modifiers', () => {
  const openExternal = vi.fn(async () => undefined);
  const link = pageLinker({ openExternal })(PATH);
  for (const over of [{}, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }]) {
    const e = click(over);
    link.onClick(e);
    expect(e.preventDefault).toHaveBeenCalled();
  }
  expect(openExternal).toHaveBeenCalledTimes(4);
  expect(openExternal).toHaveBeenCalledWith(`https://app.owox.com${PATH}`);
});

test('a middle click opens a new tab too, and another button does nothing', () => {
  const openExternal = vi.fn(async () => undefined);
  const link = pageLinker({ openExternal })(PATH);
  const middle = click({ button: 1 });
  link.onAuxClick(middle);
  expect(middle.preventDefault).toHaveBeenCalled();
  expect(openExternal).toHaveBeenCalledTimes(1);
  const right = click({ button: 2 });
  link.onAuxClick(right);
  expect(right.preventDefault).not.toHaveBeenCalled();
  expect(openExternal).toHaveBeenCalledTimes(1);
});

test('on an http host, which refuses openExternal, the page opens in place through the host navigation', () => {
  const openExternal = vi.fn(async () => undefined);
  const navigate = vi.fn();
  const hostNavigate = vi.fn();
  const e = click();
  pageLinker({ openExternal, navigate: hostNavigate } as never, 'http://localhost:5173', navigate)(PATH).onClick(e);
  expect(e.preventDefault).toHaveBeenCalled();
  expect(navigate).toHaveBeenCalledWith(PATH);
  expect(hostNavigate).not.toHaveBeenCalled();
  expect(openExternal).not.toHaveBeenCalled();
});

test('on an http host without navigation the host link click stands in', () => {
  const hostClick = vi.fn();
  const e = click();
  pageLinker({ link: () => ({ href: `http://localhost:5173${PATH}`, onClick: hostClick }), openExternal: async () => undefined })(PATH).onClick(e);
  expect(hostClick).toHaveBeenCalledWith(e);
});

test('on a host without openExternal an https click is left to the anchor', () => {
  const e = click();
  pageLinker({})(PATH).onClick(e);
  expect(e.preventDefault).not.toHaveBeenCalled();
});
