import { act, cleanup, createEvent, fireEvent, render, screen, within } from '../test-host';
import { vi } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { useState } from 'react';
import { FlowBoard } from './FlowBoard';
import { pageLinker } from './pageLink';
import { mentionedMarts } from './mentions';
import { depths, leadsTo, unplaced } from './tree';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

vi.mock('./mentions', async (orig) => { const m = await orig<typeof import('./mentions')>(); return { ...m, mentionedMarts: vi.fn(m.mentionedMarts) }; });
beforeEach(() => { vi.mocked(mentionedMarts).mockClear(); });

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const mart = (id: string) => fxMart(id, [pk(`${id}_id`), fxField('date', 'DATE')], [], `${id}_id`);
const ids = ['ads', 'emails', 'visitors', 'users', 'partners', 'revenue', 'tickets', 'spare'];
const graph = fxGraph(ids.map(mart));

const metric = (martId: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({
  id: `${martId}:${martId}_id:COUNT_DISTINCT`, name,
  fact: { martId, measure: { field: `${martId}_id`, fn: 'COUNT_DISTINCT' }, dateField: 'date', kind: 'flow', alias: name },
  plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false, ...over,
});
const cls = (id: string, name: string, order: number, over: Partial<FlowClass> = {}): FlowClass => ({ id, name, entityMartId: id, order, metrics: [metric(id, `${name} metric`)], dimensions: [], ...over });
const link = (from: string, to: string) => ({ id: `${from}-${to}`, from: { classId: from, metricId: null }, to: { classId: to, metricId: null }, name: '' });

/** Ad campaigns and Emails lead to Visitors, Visitors to Users, Users and Partners to Revenue; Support tickets is not placed. */
const flow: FlowSettings = {
  classes: [
    cls('ads', 'Ad campaigns', 0), cls('emails', 'Emails', 1), cls('visitors', 'Visitors', 0),
    cls('users', 'Users', 0, { metrics: [metric('users', 'New users', { recommended: true })], dimensions: ['country', 'plan'] }),
    cls('partners', 'Partners', 1, { dimensions: ['country'] }),
    cls('revenue', 'Revenue', 0, { metrics: [metric('revenue', 'Net revenue')] }),
    cls('tickets', 'Support tickets', 0),
  ],
  links: [link('ads', 'visitors'), link('emails', 'visitors'), link('visitors', 'users'), link('users', 'revenue'), link('partners', 'revenue')],
};

const dataTransfer = () => ({ setData: vi.fn(), getData: vi.fn(), effectAllowed: '', dropEffect: '' });
const el = (name: string) => screen.getByRole('treeitem', { name: new RegExp(`^${name}`) });

const setup = (over: { flow?: FlowSettings; criticalId?: string | null; readOnly?: boolean; graph?: typeof graph } = {}) => {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  render(
    <FlowBoard
      flow={over.flow ?? flow} target="revenue:revenue_id:COUNT_DISTINCT" criticalId={over.criticalId === undefined ? 'revenue' : over.criticalId} graph={over.graph ?? graph} warnings={[]}
      readOnly={over.readOnly ?? false} selectedId={null} martIcons={{}} onSelect={onSelect} onChange={onChange}
    />,
  );
  return { onChange, onSelect };
};

const drag = (from: HTMLElement, to: HTMLElement, y = 0) => {
  const dt = dataTransfer();
  fireEvent.dragStart(from, { dataTransfer: dt });
  // jsdom has no DragEvent, so the pointer position is set on the event by hand
  for (const make of [createEvent.dragOver, createEvent.drop]) {
    const ev = make(to, { dataTransfer: dt });
    Object.defineProperty(ev, 'clientY', { value: y });
    fireEvent(to, ev);
  }
  fireEvent.dragEnd(from, { dataTransfer: dt });
};

const next = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls[0]![0] as FlowSettings;

it('places cards by distance from the critical class', () => {
  setup();
  const col = (name: string) => (el(name).parentElement as HTMLElement).style.gridColumnStart;
  expect([col('Ad campaigns'), col('Visitors'), col('Users'), col('Revenue')]).toEqual(['1', '2', '3', '4']);
});

it('has no direction bar above the tree', () => {
  setup();
  expect(screen.queryByText('Starts here')).not.toBeInTheDocument();
  expect(document.querySelector('.gy-vf-dir')).toBeNull();
});

it('dropping a card on another makes it lead there', () => {
  const { onChange } = setup();
  drag(el('Partners'), el('Visitors'));
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
});

it('refuses a drop that would make a loop and says why', () => {
  const { onChange } = setup();
  drag(el('Users'), el('Ad campaigns'));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('This would make a loop');
});

it('while dragging, the dragged branch dims and the card under the pointer says where it leads', () => {
  setup();
  const dt = dataTransfer();
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  expect(['Visitors', 'Ad campaigns', 'Emails'].map((n) => el(n).hasAttribute('data-dim'))).toEqual([true, true, true]);
  expect(el('Users')).not.toHaveAttribute('data-dim');
  fireEvent.dragOver(el('Partners'), { dataTransfer: dt });
  expect(el('Partners')).toHaveAttribute('data-drop');
  expect(within(el('Partners')).getByText('Leads to Partners')).toBeInTheDocument();
  fireEvent.dragEnd(el('Visitors'));
  expect(el('Visitors')).not.toHaveAttribute('data-dim');
  expect(screen.queryByText('Leads to Partners')).toBeNull();
});

it('the critical class card cannot be dragged', () => {
  setup();
  expect(el('Revenue')).not.toHaveAttribute('draggable');
  expect(el('Users')).toHaveAttribute('draggable', 'true');
});

const canvas = () => document.querySelector('.gy-vf-canvas') as HTMLElement;
const ROW = 'Not in the funnel';
const row = () => screen.getByRole('region', { name: ROW });
/** The same Data Marts, with descriptions that mention Spare by title, Partners by link, and Tickets and Ads, which are classes already. */
const described = (over: { projectDescription?: string | null; contexts?: string[] } = {}) => ({
  ...graph,
  inputs: { ...graph.inputs, projectDescription: over.projectDescription === undefined ? 'We care about Spare and [partners](https://x.io/ui/p/data-marts/partners/overview).' : over.projectDescription, contexts: (over.contexts ?? ['Tickets and Ads are here.']).map((d, i) => ({ id: `c${i}`, name: `C${i}`, description: d })) },
});

it('dropping on the row below the canvas takes the class and its causes out of the tree', () => {
  const { onChange } = setup();
  const dt = dataTransfer();
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  fireEvent.dragOver(row(), { dataTransfer: dt });
  fireEvent.drop(row(), { dataTransfer: dt });
  const out = next(onChange);
  expect(unplaced(out, 'revenue').map((c) => c.id).sort()).toEqual(['ads', 'emails', 'tickets', 'visitors']);
  expect(out.links.map((l) => l.id)).toContain('ads-visitors');
  expect(leadsTo(out, 'visitors')).toBeNull();
  expect(depths(out, 'revenue').has('users')).toBe(true);
});

it('a drop on empty canvas no longer takes a class out of the tree', () => {
  const { onChange } = setup();
  const dt = dataTransfer();
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  fireEvent.dragOver(screen.getByRole('tree', { name: 'Value tree' }), { dataTransfer: dt });
  fireEvent.drop(screen.getByRole('tree', { name: 'Value tree' }), { dataTransfer: dt });
  fireEvent.drop(canvas(), { dataTransfer: dt });
  expect(onChange).not.toHaveBeenCalled();
});

it('a drop on a placed card links it and does not also unlink it from the canvas', () => {
  const { onChange } = setup();
  drag(el('Partners'), el('Visitors'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
});

it('the critical class is never taken out of the tree by a drop on the row', () => {
  const { onChange } = setup();
  fireEvent.drop(row(), { dataTransfer: { ...dataTransfer(), getData: () => 'revenue' } });
  expect(onChange).not.toHaveBeenCalled();
});

it('the row shows a dashed outline while a card of the tree is dragged over it, and not for a card already in it', () => {
  setup();
  const dt = dataTransfer();
  expect(row()).not.toHaveAttribute('data-drop');
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  expect(row()).not.toHaveAttribute('data-drop');
  fireEvent.dragOver(row(), { dataTransfer: dt });
  expect(row()).toHaveAttribute('data-drop');
  fireEvent.dragLeave(row(), { dataTransfer: dt });
  expect(row()).not.toHaveAttribute('data-drop');
  fireEvent.dragEnd(el('Visitors'));
  fireEvent.dragStart(screen.getByRole('button', { name: 'Support tickets' }), { dataTransfer: dt });
  fireEvent.dragOver(row(), { dataTransfer: dt });
  expect(row()).not.toHaveAttribute('data-drop');
});

it('a drop on a card\'s + button or on its wrapper links the class and does not unlink it', () => {
  const { onChange } = setup();
  drag(el('Partners'), screen.getByRole('button', { name: 'Add a class that leads to Visitors' }));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
  onChange.mockClear();
  drag(el('Partners'), el('Users').parentElement as HTMLElement);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('users');
});

it('the canvas holds only the tree, and the row below it has a heading, the saved unplaced classes and the dashed Add class card', () => {
  setup();
  expect(canvas()).not.toContainElement(row());
  expect(screen.queryByRole('region', { name: 'Not in the tree yet' })).toBeNull();
  expect(row().querySelector('h3, h4')).toHaveTextContent('Mentioned in contexts and the project description');
  expect(within(row()).getAllByRole('button', { name: /^(?!Remove )/ }).map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Support tickets', '+ Add class']);
  expect(within(row()).getByRole('button', { name: '+ Add class' })).toHaveClass('gy-vf-add');
  expect(screen.getAllByRole('button', { name: '+ Add class' })).toHaveLength(1);
  expect(document.querySelector('.gy-vf-bar')).toBeNull();
});

it('the row is there for an editor even when every class is placed', () => {
  const all: FlowSettings = { ...flow, classes: flow.classes.filter((c) => c.id !== 'tickets') };
  setup({ flow: all });
  expect(screen.queryByRole('list')).toBeNull();
  expect(within(row()).getByRole('button', { name: '+ Add class' })).toBeInTheDocument();
});

it('a class taken out of the tree is in the row with the classes that lead to it', () => {
  const { onChange } = setup();
  drag(el('Visitors'), row());
  const out = next(onChange);
  cleanup();
  setup({ flow: out });
  expect(within(row()).getAllByRole('button', { name: /^(?!Remove )/ }).map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Ad campaigns', 'Emails', 'Visitors', 'Support tickets', '+ Add class']);
});

describe('suggested Data Marts', () => {
  const names = () => within(row()).getAllByRole('button', { name: /^(?!Remove )/ }).map((b) => b.getAttribute('aria-label') ?? b.textContent);
  const suggested = (name: string) => within(row()).getByRole('button', { name });

  it('follow the saved classes in the row, in the order of the descriptions, and come before the Add class card', () => {
    setup({ graph: described() });
    // Partners, Tickets and Ads have a class already
    expect(names()).toEqual(['Support tickets', 'Spare, suggested', '+ Add class']);
  });

  it('come in the order of the descriptions: the project first, then each context, each by first position', () => {
    const small: FlowSettings = { classes: [flow.classes.find((c) => c.id === 'revenue')!], links: [] };
    const g = described({ projectDescription: 'Users first, then [partners](https://x.io/ui/p/data-marts/partners/overview).', contexts: ['Spare, and Visitors before it? No, Visitors after Spare.', 'Emails, suggested'] });
    setup({ flow: small, graph: g });
    expect(names()).toEqual(['Users, suggested', 'Partners, suggested', 'Spare, suggested', 'Visitors, suggested', 'Emails, suggested', '+ Add class']);
  });

  it('are a class card with a dashed border, the same badges and no label for its state', () => {
    setup({ graph: described() });
    const spare = suggested('Spare, suggested');
    expect(spare).toHaveAttribute('data-suggested');
    expect(spare.querySelector('.gy-vf-head svg')).not.toBeNull();
    expect(spare.querySelector('.gy-vf-badges .gy-vf-badge')).toHaveTextContent('2 fields');
    expect(suggested('Support tickets')).not.toHaveAttribute('data-suggested');
  });

  it('list a Data Mart only when it can define a class and has no class yet', () => {
    const marts = ids.map(mart);
    const bare = fxMart('bare', [fxField('x', 'STRING')]);
    const g = { ...fxGraph([...marts, bare]), };
    g.inputs = { ...g.inputs, projectDescription: 'Bare, Spare and Users.', contexts: [] };
    setup({ graph: g });
    expect(names()).toEqual(['Support tickets', 'Spare, suggested', '+ Add class']);
  });

  it('become a class that leads to the card they are dropped on', () => {
    const { onChange } = setup({ graph: described() });
    drag(suggested('Spare, suggested'), el('Users'));
    const out = next(onChange);
    const added = out.classes.find((c) => c.entityMartId === 'spare')!;
    expect(added.name).toBe('Spare');
    expect(added.metrics.map((m) => m.id)).toEqual(['spare:spare_id:COUNT_DISTINCT']);
    expect(leadsTo(out, added.id)?.to.classId).toBe('users');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('dropped on the row, or on the canvas, change nothing', () => {
    const { onChange } = setup({ graph: described() });
    drag(suggested('Spare, suggested'), row());
    drag(suggested('Spare, suggested'), screen.getByRole('tree', { name: 'Value tree' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('become a class on a click and open its sheet, and stay in the row', () => {
    const { onChange, onSelect } = setup({ graph: described() });
    fireEvent.click(suggested('Spare, suggested'));
    const out = next(onChange);
    const added = out.classes.find((c) => c.entityMartId === 'spare')!;
    expect(leadsTo(out, added.id)).toBeNull();
    expect(onSelect).toHaveBeenCalledWith(added.id);
    cleanup();
    setup({ flow: out, graph: described() });
    expect(names()).toEqual(['Support tickets', 'Spare', '+ Add class']);
    expect(suggested('Spare')).not.toHaveAttribute('data-suggested');
  });

  it('become a class on Enter and on Space too', () => {
    for (const key of ['Enter', ' ']) {
      const { onChange, onSelect } = setup({ graph: described() });
      fireEvent.keyDown(suggested('Spare, suggested'), { key });
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('a member sees them and can neither drag nor click one into a class', () => {
    const { onChange, onSelect } = setup({ graph: described(), readOnly: true });
    const cards = [...row().querySelectorAll('[data-class-id]')];
    expect(cards.map((c) => c.querySelector('.gy-vf-title')!.textContent)).toEqual(['Support tickets', 'Spare']);
    // the read-only suggestion is a labelled group inside a list item
    const spare = within(row()).getByText('Spare').closest('[data-class-id]') as HTMLElement;
    expect(spare).toHaveAttribute('role', 'group');
    expect(spare).toHaveAttribute('aria-label', 'Spare, suggested');
    expect(spare.closest('[role="listitem"]')).not.toBeNull();
    expect(spare).not.toHaveAttribute('draggable');
    fireEvent.click(spare);
    fireEvent.keyDown(spare, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('are named "<name>, suggested" for assistive technology while the visible text stays the name', () => {
    setup({ graph: described() });
    const spare = suggested('Spare, suggested');
    expect(spare.querySelector('.gy-vf-title')).toHaveTextContent(/^Spare$/);
    expect(within(row()).getByRole('button', { name: 'Support tickets' })).toBeInTheDocument();
  });

  it('are not searched for again when the board rerenders with the same descriptions', () => {
    const g = described();
    const props = { flow, target: null, criticalId: 'revenue', graph: g, warnings: [], readOnly: false, selectedId: null, martIcons: {}, onSelect: vi.fn(), onChange: vi.fn() };
    const { rerender } = render(<FlowBoard {...props} />);
    expect(mentionedMarts).toHaveBeenCalledTimes(1);
    rerender(<FlowBoard {...props} flow={{ ...flow }} selectedId="users" />);
    rerender(<FlowBoard {...props} flow={{ ...flow, classes: [...flow.classes] }} onSelect={vi.fn()} />);
    expect(mentionedMarts).toHaveBeenCalledTimes(1);
    rerender(<FlowBoard {...props} graph={described({ projectDescription: 'Spare' })} />);
    expect(mentionedMarts).toHaveBeenCalledTimes(2);
  });

  it('are none when nothing is mentioned', () => {
    setup({ graph: described({ projectDescription: null, contexts: [] }) });
    expect(names()).toEqual(['Support tickets', '+ Add class']);
  });
});

it('dropping a tray card on a class puts it in the tree', () => {
  const { onChange } = setup();
  drag(screen.getByRole('button', { name: 'Support tickets' }), el('Users'));
  expect(leadsTo(next(onChange), 'tickets')?.to.classId).toBe('users');
});

it('the upper and lower thirds of a sibling reorder; the middle leads to it', () => {
  const { onChange } = setup();
  const target = el('Emails');
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 90, bottom: 190, left: 0, right: 0, width: 0, x: 0, y: 100, toJSON() {} } as DOMRect);
  drag(el('Ad campaigns'), target, 185);
  const after = next(onChange);
  expect(after.classes.find((c) => c.id === 'emails')!.order).toBe(0);
  expect(after.classes.find((c) => c.id === 'ads')!.order).toBe(1);
  onChange.mockClear();
  const first = el('Ad campaigns');
  vi.spyOn(first, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 90, bottom: 190, left: 0, right: 0, width: 0, x: 0, y: 100, toJSON() {} } as DOMRect);
  drag(el('Emails'), first, 105);
  expect(next(onChange).classes.find((c) => c.id === 'emails')!.order).toBe(0);
});

it('the Add class picker offers a two-key Data Mart and adds it with a unique count, and hides one with no key', () => {
  const g = fxGraph([fxMart('monthly', [pk('month'), pk('customer_id'), fxField('date', 'DATE')], [], ['month', 'customer_id']), fxMart('none', [fxField('x', 'STRING')])]);
  const onChange = vi.fn();
  render(<FlowBoard flow={{ classes: [], links: [] }} target={null} criticalId={null} graph={g} warnings={[]} readOnly={false} selectedId={null} martIcons={{}} onSelect={vi.fn()} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
  expect(within(screen.getByRole('menu', { name: 'Pick a Data Mart' })).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['Monthly']);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Monthly' }));
  const added = next(onChange).classes[0]!;
  expect(added.metrics.map((m) => [m.id, m.fact.measure])).toEqual([['monthly:month:COUNT_DISTINCT', { field: 'month', fn: 'COUNT_DISTINCT' }]]);
});

it('the picker says so when every Data Mart without a class lacks a primary key', () => {
  render(<FlowBoard flow={{ classes: [], links: [] }} target={null} criticalId={null} graph={fxGraph([fxMart('none', [fxField('x', 'STRING')])])} warnings={[]} readOnly={false} selectedId={null} martIcons={{}} onSelect={vi.fn()} onChange={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
  expect(screen.getByText('No Data Marts left with a primary key')).toBeInTheDocument();
});

it('the Add class picker filters Data Marts by what is typed, and Enter takes the first match', () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
  const menu = screen.getByRole('menu', { name: 'Pick a Data Mart' });
  const search = screen.getByRole('searchbox', { name: 'Search Data Marts' });
  expect(document.activeElement).toBe(search);
  const all = within(menu).getAllByRole('menuitem').length;
  fireEvent.change(search, { target: { value: 'spa' } });
  expect(within(menu).getAllByRole('menuitem')).toHaveLength(1);
  expect(all).toBeGreaterThan(0);
  fireEvent.change(search, { target: { value: 'zzz' } });
  expect(within(menu).queryAllByRole('menuitem')).toHaveLength(0);
  expect(screen.getByText('No Data Marts match')).toHaveAttribute('role', 'status');
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(search, { target: { value: 'SPARE' } });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(next(onChange).classes.some((c) => c.entityMartId === 'spare')).toBe(true);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add class' }));
});

it('Escape in the picker search closes it and gives focus back to its button, also for the + on a card', () => {
  setup();
  const plus = screen.getByRole('button', { name: 'Add a class that leads to Users' });
  fireEvent.click(plus);
  const search = screen.getByRole('searchbox', { name: 'Search Data Marts' });
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(document.activeElement).toBe(plus);
});

it('the search is empty again when the picker reopens, and the arrow keys step into the list', () => {
  setup();
  const add = screen.getByRole('button', { name: '+ Add class' });
  fireEvent.click(add);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'spa' } });
  fireEvent.click(add);
  fireEvent.click(add);
  const search = screen.getByRole('searchbox') as HTMLInputElement;
  expect(search.value).toBe('');
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  expect(document.activeElement).toHaveAttribute('role', 'menuitem');
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(search);
});

it('+ on a card adds a class that leads to it', () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Add a class that leads to Users' }));
  fireEvent.click(within(screen.getByRole('menu', { name: 'Pick a Data Mart' })).getByRole('menuitem', { name: /Spare/ }));
  const out = next(onChange);
  const added = out.classes.find((c) => c.entityMartId === 'spare')!;
  expect(leadsTo(out, added.id)?.to.classId).toBe('users');
});

it('shows the slot and no tree when there is no critical class', () => {
  setup({ criticalId: null });
  expect(screen.getByText('Set the critical number in Setup. Its Data Mart is the goal of the funnel.')).toBeInTheDocument();
  expect(screen.queryAllByRole('treeitem')).toHaveLength(0);
  expect(screen.getByRole('list')).toBeInTheDocument();
  expect(within(screen.getByRole('list')).getAllByRole('button', { name: /^(?!Remove )/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Ad campaigns', 'Emails', 'Visitors', 'Users', 'Partners', 'Revenue', 'Support tickets']);
  expect(document.querySelectorAll('[data-from]')).toHaveLength(0);
});

it('the goal card is the rightmost and carries no label, only what every card shows', () => {
  setup();
  const col = (name: string) => Number((el(name).parentElement as HTMLElement).style.gridColumnStart);
  expect(['Ad campaigns', 'Visitors', 'Users', 'Partners'].every((n) => col(n) < col('Revenue'))).toBe(true);
  expect(el('Revenue')).toHaveTextContent(/^Revenue2 fields/);
});

it('a card shows no metrics, star or recommended tick, even when its class has metrics', () => {
  setup();
  const users = el('Users');
  expect(within(users).queryByText('New users')).toBeNull();
  expect(within(users).queryByTitle('Recommended')).toBeNull();
  expect(within(users).queryByTitle('Target metric')).toBeNull();
  expect(within(users).queryByText(/recommended/)).toBeNull();
  expect(within(el('Revenue')).queryByText('★')).toBeNull();
});

it('counts a Data Mart\'s own fields, not disconnected or hidden ones', () => {
  const m = fxMart('spare', [fxField('a', 'STRING'), fxField('b', 'STRING', { status: 'DISCONNECTED' }), fxField('c', 'STRING', { isHiddenForReporting: true }), fxField('d', 'STRING')]);
  const g = fxGraph([...ids.slice(0, 7).map(mart), m]);
  const f: FlowSettings = { classes: [cls('revenue', 'Revenue', 0), cls('spare', 'Spare', 0)], links: [link('spare', 'revenue')] };
  render(<FlowBoard flow={f} target={null} criticalId="revenue" graph={g} warnings={[]} readOnly={false} selectedId={null} martIcons={{}} onSelect={vi.fn()} onChange={vi.fn()} />);
  expect(el('Spare').querySelector('.gy-vf-badge')).toHaveTextContent('2 fields');
});

it('free and placed cards share one layout', () => {
  const out = flow;
  setup({ flow: { ...out, links: out.links.filter((l) => l.from.classId !== 'ads') } });
  const free = screen.getByRole('button', { name: 'Ad campaigns' });
  expect(free.querySelector('.gy-vf-head')).not.toBeNull();
  expect(free.querySelector('.gy-vf-badges')).not.toBeNull();
  expect(free.querySelector('.gy-vf-foot')).not.toBeNull();
  expect(free.className).toBe(el('Users').className.replace(' gy-vf-on', '').replace(' gy-vf-top', ''));
});

it('tree columns have a fixed card width, so a lone card does not stretch', () => {
  setup();
  expect((document.querySelector('.gy-vf-cols') as HTMLElement).style.gridTemplateColumns).toBe('repeat(4, 15rem)');
});

it('a member cannot drag or add', () => {
  setup({ readOnly: true });
  expect(document.querySelector('[draggable="true"]')).toBeNull();
  expect(screen.queryAllByRole('button', { name: /^Add a class that leads to/ })).toHaveLength(0);
  expect(screen.queryByRole('button', { name: '+ Add class' })).toBeNull();
  fireEvent.dragStart(el('Users'), { dataTransfer: dataTransfer() });
  expect(el('Users')).not.toHaveAttribute('data-dim');
  expect(row()).toBeInTheDocument();
});

it('a member with nothing unplaced and nothing mentioned sees no row', () => {
  const all: FlowSettings = { ...flow, classes: flow.classes.filter((c) => c.id !== 'tickets') };
  setup({ flow: all, readOnly: true });
  expect(screen.queryByRole('region', { name: ROW })).toBeNull();
});

it('is a tree for assistive technology', () => {
  const { onSelect } = setup();
  expect(screen.getByRole('tree', { name: 'Value tree' })).toBeInTheDocument();
  expect(el('Visitors')).toHaveAttribute('aria-level', '3');
  expect(el('Revenue')).toHaveAttribute('aria-level', '1');
  expect(el('Visitors')).toHaveAttribute('aria-selected', 'false');
  fireEvent.keyDown(el('Visitors'), { key: ' ' });
  expect(onSelect).toHaveBeenCalledWith('visitors');
});

it('arrows into one class end in one shared arrowhead', () => {
  setup();
  expect(document.querySelectorAll('[data-from]')).toHaveLength(5);
  expect(document.querySelectorAll('[data-stub-to="visitors"]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-stub-to]')).toHaveLength(3);
});

describe('arrow handles', () => {
  const handle = (linkId: string, end: 'start' | 'end') => document.querySelector(`[data-link-id="${linkId}"] [data-handle="${end}"]`) as SVGElement;
  const cardEl = (id: string) => document.querySelector(`[data-class-id="${id}"]`) as HTMLElement;
  const real = document.elementFromPoint;
  /** What the pointer is over, as the browser would say. */
  const pointerOver = (target: Element | null) => { document.elementFromPoint = () => target; };
  afterEach(() => { document.elementFromPoint = real; });
  const grab = (linkId: string, end: 'start' | 'end') => fireEvent.pointerDown(handle(linkId, end), { button: 0, clientX: 5, clientY: 5, pointerId: 1 });
  const move = (target: Element | null, x = 40, y = 40) => { pointerOver(target); fireEvent.pointerMove(document, { clientX: x, clientY: y, pointerId: 1, buttons: 1 }); };
  const release = () => fireEvent.pointerUp(document, { clientX: 40, clientY: 40, pointerId: 1 });
  const canvas = () => document.querySelector('.gy-vf-canvas') as HTMLElement;
  it('an editor gets a handle at both ends of every arrow, a member none', () => {
    setup();
    expect(document.querySelectorAll('[data-handle="start"]')).toHaveLength(5);
    expect(document.querySelectorAll('[data-handle="end"]')).toHaveLength(5);
    cleanup();
    setup({ readOnly: true });
    expect(document.querySelectorAll('[data-handle]')).toHaveLength(0);
  });

  it('the end handle dropped on another placed card leads the class there, keeping the link', () => {
    const { onChange } = setup();
    grab('partners-revenue', 'end');
    move(cardEl('visitors'));
    expect(cardEl('visitors')).toHaveAttribute('data-drop');
    expect(document.querySelector('.gy-vf-ghost')).not.toBeNull();
    release();
    const g = next(onChange);
    expect(leadsTo(g, 'partners')).toMatchObject({ id: 'partners-revenue', to: { classId: 'visitors', metricId: null } });
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
  });

  it('the beginning handle dropped on a free card makes that class take over and frees the old one', () => {
    const { onChange } = setup();
    grab('ads-visitors', 'start');
    move(cardEl('tickets'));
    release();
    const g = next(onChange);
    expect(leadsTo(g, 'tickets')?.to.classId).toBe('visitors');
    expect(leadsTo(g, 'ads')).toBeNull();
    expect(unplaced(g, 'revenue').map((c) => c.id)).toContain('ads');
  });

  it('the beginning handle dropped on another placed card moves the arrow there', () => {
    const { onChange } = setup();
    grab('ads-visitors', 'start');
    move(cardEl('partners'));
    release();
    expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
  });

  it.each(['start', 'end'] as const)('the %s handle dropped on the empty canvas removes the link and frees the class', (end) => {
    const { onChange } = setup();
    grab('users-revenue', end);
    move(canvas());
    release();
    const g = next(onChange);
    expect(g.links.some((l) => l.id === 'users-revenue')).toBe(false);
    expect(unplaced(g, 'revenue').map((c) => c.id)).toEqual(expect.arrayContaining(['users', 'visitors', 'ads', 'emails', 'tickets']));
  });

  it('an arrow end dropped on a suggested card changes nothing, and suggested cards are dimmed while it is held', () => {
    for (const end of ['start', 'end'] as const) {
      const { onChange } = setup({ graph: described() });
      const spare = cardEl('suggest:spare');
      grab('ads-visitors', end);
      move(spare);
      expect(spare).toHaveAttribute('data-dim');
      expect(spare).not.toHaveAttribute('data-drop');
      release();
      expect(onChange).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('a card is lit during an arrow drag only when the drop would be accepted', () => {
    setup();
    grab('users-revenue', 'end');
    move(cardEl('ads'));
    expect(cardEl('ads')).not.toHaveAttribute('data-drop');
    move(cardEl('partners'));
    expect(cardEl('partners')).toHaveAttribute('data-drop');
    release();
  });

  it('a refused drop says why, dims the card while dragging and changes nothing', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    move(cardEl('ads'));
    expect(cardEl('ads')).toHaveAttribute('data-dim');
    expect(cardEl('ads')).not.toHaveAttribute('data-drop');
    release();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('This would make a loop');
  });

  it('the critical class can never take over a beginning', () => {
    const { onChange } = setup();
    grab('ads-visitors', 'start');
    move(cardEl('revenue'));
    expect(cardEl('revenue')).toHaveAttribute('data-dim');
    release();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('This is the goal. Change the critical number in Setup.');
  });

  it('a drop on the card the handle belongs to changes nothing', () => {
    const { onChange } = setup();
    grab('ads-visitors', 'start');
    move(cardEl('ads'));
    release();
    grab('ads-visitors', 'end');
    move(cardEl('visitors'));
    release();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Escape and a pointer cancel end the drag with no change', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    move(canvas());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
    release();
    grab('users-revenue', 'start');
    move(canvas());
    fireEvent.pointerCancel(document, { pointerId: 1 });
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
    release();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a drop outside the canvas, or on the Add class card, changes nothing', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    move(document.body);
    release();
    grab('users-revenue', 'end');
    move(document.querySelector('.gy-vf-add'));
    release();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a drop on the + button of a card counts as that card, not as the empty canvas', () => {
    const { onChange } = setup();
    grab('partners-revenue', 'end');
    move(document.querySelector('[data-class-id="visitors"]')!.parentElement!.querySelector('.gy-vf-plusbtn'));
    release();
    expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
  });

  it('an end handle dropped on a free card changes nothing, and free cards are dimmed meanwhile', () => {
    const { onChange } = setup();
    grab('partners-revenue', 'end');
    move(cardEl('tickets'));
    expect(cardEl('tickets')).toHaveAttribute('data-dim');
    release();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('grab, release at the same point, nothing changes', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    pointerOver(canvas());
    fireEvent.pointerUp(document, { clientX: 5, clientY: 5, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
  });

  it('the drag starts only after the pointer moved 4 px', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    move(canvas(), 7, 7);
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
    expect(document.querySelector('[data-dim]')).toBeNull();
    fireEvent.pointerUp(document, { clientX: 7, clientY: 7, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    grab('users-revenue', 'end');
    move(canvas(), 12, 5);
    expect(document.querySelector('.gy-vf-ghost')).not.toBeNull();
    release();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('losing window focus, or a move with no button down, ends the drag with no change', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    move(canvas());
    fireEvent.blur(window);
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
    release();
    grab('users-revenue', 'end');
    move(canvas());
    pointerOver(canvas());
    fireEvent.pointerMove(document, { clientX: 50, clientY: 50, pointerId: 1, buttons: 0 });
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
    release();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('ignores moves, releases and cancels from another pointer', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    move(canvas());
    pointerOver(canvas());
    fireEvent.pointerMove(document, { clientX: 90, clientY: 90, pointerId: 2, buttons: 1 });
    fireEvent.pointerCancel(document, { pointerId: 2 });
    fireEvent.pointerUp(document, { clientX: 90, clientY: 90, pointerId: 2 });
    expect(onChange).not.toHaveBeenCalled();
    expect(document.querySelector('.gy-vf-ghost')).not.toBeNull();
    release();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('captures the pointer on the handle', () => {
    setup();
    const h = handle('users-revenue', 'end');
    const capture = vi.fn();
    (h as unknown as { setPointerCapture: typeof capture }).setPointerCapture = capture;
    grab('users-revenue', 'end');
    expect(capture).toHaveBeenCalledWith(1);
  });

  it('a drag ends with no change when the board turns read only meanwhile', () => {
    const onChange = vi.fn();
    const props = { flow, target: 'revenue:revenue_id:COUNT_DISTINCT', criticalId: 'revenue', graph, warnings: [], selectedId: null, martIcons: {}, onSelect: vi.fn(), onChange };
    const { rerender } = render(<FlowBoard {...props} readOnly={false} />);
    grab('users-revenue', 'end');
    move(canvas());
    expect(document.querySelector('.gy-vf-ghost')).not.toBeNull();
    rerender(<FlowBoard {...props} readOnly />);
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
    release();
    expect(onChange).not.toHaveBeenCalled();
  });

  describe('hovering arrows that share an arrowhead', () => {
    const own = (id: string) => document.querySelector(`[data-link-id="${id}"] > .gy-vf-hit`)!;
    const stubHit = (to: string) => document.querySelector(`[data-stub-hit-to="${to}"]`)!;
    const hovered = () => [...document.querySelectorAll('g[data-hover]')].map((g) => g.getAttribute('data-link-id'));

    it.each([['ads-visitors', 'emails-visitors'], ['emails-visitors', 'ads-visitors']])('%s stays hovered over the shared stub and its end handle takes the grab; so does its sibling %s', (a, b) => {
      const { onChange } = setup();
      fireEvent.pointerEnter(own(a));
      expect(hovered()).toEqual([a]);
      fireEvent.pointerLeave(own(a));
      fireEvent.pointerEnter(stubHit('visitors'));
      expect(hovered()).toEqual([a]);
      grab(a, 'end');
      move(cardEl('users'));
      release();
      expect(leadsTo(next(onChange), a.split('-')[0]!)?.to.classId).toBe('users');
      // the sibling is only hovered by entering its own curve
      cleanup();
      setup();
      fireEvent.pointerEnter(own(b));
      fireEvent.pointerLeave(own(b));
      fireEvent.pointerEnter(stubHit('visitors'));
      expect(hovered()).toEqual([b]);
    });

    it('the hovered arrow changes only when the pointer enters another arrow\'s own curve', () => {
      setup();
      fireEvent.pointerEnter(own('ads-visitors'));
      fireEvent.pointerEnter(stubHit('visitors'));
      expect(hovered()).toEqual(['ads-visitors']);
      fireEvent.pointerEnter(own('emails-visitors'));
      expect(hovered()).toEqual(['emails-visitors']);
    });

    it('with nothing hovered the stub picks the first arrow into its class', () => {
      setup();
      fireEvent.pointerEnter(stubHit('revenue'));
      expect(hovered()).toEqual(['users-revenue']);
    });

    it('the hovered arrow paints last, and clears a moment after the pointer leaves the arrows', () => {
      vi.useFakeTimers();
      try {
        setup();
        fireEvent.pointerEnter(own('ads-visitors'));
        const order = [...document.querySelectorAll('g[data-link-id]')].map((g) => g.getAttribute('data-link-id'));
        expect(order.at(-1)).toBe('ads-visitors');
        fireEvent.pointerLeave(own('ads-visitors'), { pointerType: 'mouse' });
        fireEvent.pointerEnter(handle('ads-visitors', 'end'));
        act(() => { vi.advanceTimersByTime(500); });
        expect(hovered()).toEqual(['ads-visitors']);
        fireEvent.pointerLeave(handle('ads-visitors', 'end'), { pointerType: 'mouse' });
        expect(hovered()).toEqual(['ads-visitors']);
        act(() => { vi.advanceTimersByTime(500); });
        expect(hovered()).toEqual([]);
      } finally { vi.useRealTimers(); }
    });

    it('a touch hover survives the pointerleave that follows pointerup, and clears on a pointerdown elsewhere', () => {
      vi.useFakeTimers();
      try {
        setup();
        fireEvent.pointerDown(own('emails-visitors'), { pointerType: 'touch', button: 0 });
        fireEvent.pointerUp(own('emails-visitors'), { pointerType: 'touch' });
        fireEvent.pointerLeave(own('emails-visitors'), { pointerType: 'touch' });
        fireEvent.pointerLeave(handle('emails-visitors', 'end'), { pointerType: 'touch' });
        fireEvent.pointerLeave(stubHit('visitors'), { pointerType: 'touch' });
        act(() => { vi.advanceTimersByTime(500); });
        expect(hovered()).toEqual(['emails-visitors']);
        // a touch on the handle itself is not "elsewhere"
        fireEvent.pointerDown(handle('emails-visitors', 'end'), { pointerType: 'touch', button: 0, pointerId: 3 });
        fireEvent.pointerUp(document, { pointerType: 'touch', pointerId: 3 });
        expect(hovered()).toEqual(['emails-visitors']);
        fireEvent.pointerDown(document.querySelector('.gy-vf-canvas')!, { pointerType: 'touch', button: 0 });
        expect(hovered()).toEqual([]);
      } finally { vi.useRealTimers(); }
    });

    it('a touch on an arrow hovers it, so the next touch can take a handle', () => {
      setup();
      fireEvent.pointerDown(own('emails-visitors'), { pointerType: 'touch', button: 0 });
      expect(hovered()).toEqual(['emails-visitors']);
    });

    it('the end handle sits on the arrowhead, 5 px before the tip, and stubs paint before the arrows', () => {
      setup();
      const tip = Number(document.querySelector('[data-stub-to="visitors"]')!.getAttribute('d')!.match(/L(-?[\d.]+)/)![1]);
      expect(Number(handle('ads-visitors', 'end').getAttribute('cx'))).toBe(tip - 5);
      expect(Number(handle('emails-visitors', 'end').getAttribute('cx'))).toBe(tip - 5);
      const all = [...document.querySelectorAll('[data-stub-to], g[data-link-id]')];
      const lastStub = all.map((e) => e.hasAttribute('data-stub-to')).lastIndexOf(true);
      expect(all.slice(0, lastStub + 1).every((e) => e.hasAttribute('data-stub-to'))).toBe(true);
    });
  });

  it('only the primary button grabs a handle', () => {
    setup();
    fireEvent.pointerDown(handle('users-revenue', 'end'), { button: 2, clientX: 5, clientY: 5 });
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
  });

  it('keeps no listeners after the drag ends', () => {
    const { onChange } = setup();
    grab('users-revenue', 'end');
    move(canvas());
    release();
    onChange.mockClear();
    fireEvent.pointerUp(document, { clientX: 1, clientY: 1 });
    move(canvas());
    expect(document.querySelector('.gy-vf-ghost')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('the canvas scrolls by itself while something is dragged to its edge', () => {
  let frames: FrameRequestCallback[] = [];
  const cancelled = vi.fn();
  const canvas = () => document.querySelector('.gy-vf-canvas') as HTMLElement;
  /** Runs the queued animation frames once, as the browser would on its next frame. */
  const frame = () => { const run = frames; frames = []; act(() => { run.forEach((cb) => cb(0)); }); };
  /** A canvas 500 px wide, at x 0, that can scroll to 100, with the tree sliding left as it scrolls. */
  const roomy = (start = 0) => {
    const c = canvas();
    let left = start;
    Object.defineProperty(c, 'scrollLeft', { get: () => left, set: (v: number) => { left = Math.max(0, Math.min(100, v)); }, configurable: true });
    c.getBoundingClientRect = () => ({ left: 0, right: 500, top: 0, bottom: 300, width: 500, height: 300, x: 0, y: 0, toJSON: () => ({}) });
    (document.querySelector('.gy-vf-cols') as HTMLElement).getBoundingClientRect = () => ({ left: -left, right: 800 - left, top: 0, bottom: 300, width: 800, height: 300, x: -left, y: 0, toJSON: () => ({}) });
    return c;
  };
  const real = document.elementFromPoint;
  beforeEach(() => {
    frames = [];
    cancelled.mockClear();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { frames.push(cb); return frames.length; });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { cancelled(id); frames = []; });
  });
  afterEach(() => { vi.restoreAllMocks(); document.elementFromPoint = real; });
  const grab = () => fireEvent.pointerDown(document.querySelector('[data-link-id="users-revenue"] [data-handle="end"]')!, { button: 0, clientX: 300, clientY: 100, pointerId: 1 });
  const at = (x: number) => { document.elementFromPoint = () => canvas(); fireEvent.pointerMove(document, { clientX: x, clientY: 100, pointerId: 1, buttons: 1 }); };

  it('an arrow end near the right edge scrolls the canvas 12 px a frame, and stops when the pointer leaves the zone', () => {
    setup();
    const c = roomy();
    grab();
    at(470);
    frame(); expect(c.scrollLeft).toBe(12);
    frame(); expect(c.scrollLeft).toBe(24);
    at(250);
    frame(); expect(c.scrollLeft).toBe(24);
    expect(frames).toHaveLength(0);
  });

  it('near the left edge it scrolls back, and stops at the limit', () => {
    setup();
    const c = roomy(30);
    grab();
    at(20);
    frame(); expect(c.scrollLeft).toBe(18);
    frame(); expect(c.scrollLeft).toBe(6);
    frame(); expect(c.scrollLeft).toBe(0);
    frame();
    expect(c.scrollLeft).toBe(0);
    expect(frames).toHaveLength(0);
  });

  it('does not scroll before the grab has become a drag, and stops when the drag ends', () => {
    setup();
    const c = roomy();
    grab();
    at(303);
    expect(frames).toHaveLength(0);
    at(480);
    frame(); expect(c.scrollLeft).toBe(12);
    fireEvent.pointerUp(document, { clientX: 480, clientY: 100, pointerId: 1 });
    frame(); expect(c.scrollLeft).toBe(12);
    expect(frames).toHaveLength(0);
  });

  it('the ghost line and the card under the pointer follow the scroll', () => {
    setup();
    roomy();
    grab();
    at(480);
    const x2 = () => Number(document.querySelector('.gy-vf-ghost')!.getAttribute('x2'));
    const first = x2();
    frame();
    expect(x2()).toBe(first + 12);
  });

  it('a card dragged by HTML5 drag scrolls the canvas too, and stops at dragend', () => {
    setup();
    const c = roomy(50);
    const tickets = document.querySelector('[data-class-id="tickets"]') as HTMLElement;
    fireEvent.dragStart(tickets, { dataTransfer: dataTransfer() });
    const over = createEvent.dragOver(document.querySelector('[data-class-id="users"]')!, { dataTransfer: dataTransfer() });
    Object.defineProperty(over, 'clientX', { value: 10 });
    fireEvent(document.querySelector('[data-class-id="users"]')!, over);
    frame(); expect(c.scrollLeft).toBe(38);
    fireEvent.dragEnd(tickets, { dataTransfer: dataTransfer() });
    frame(); expect(c.scrollLeft).toBe(38);
    expect(frames).toHaveLength(0);
  });

  it('a card dragged out of the canvas stops the scroll', () => {
    setup();
    const c = roomy(50);
    const tickets = document.querySelector('[data-class-id="tickets"]') as HTMLElement;
    fireEvent.dragStart(tickets, { dataTransfer: dataTransfer() });
    const over = createEvent.dragOver(document.querySelector('[data-class-id="users"]')!, { dataTransfer: dataTransfer() });
    Object.defineProperty(over, 'clientX', { value: 10 });
    fireEvent(document.querySelector('[data-class-id="users"]')!, over);
    frame(); expect(c.scrollLeft).toBe(38);
    // leaving to a card inside the canvas keeps it going; leaving the canvas stops it
    const leave = (to: Element) => { const ev = createEvent.dragLeave(canvas()); Object.defineProperty(ev, 'relatedTarget', { value: to }); fireEvent(canvas(), ev); };
    leave(document.querySelector('[data-class-id="users"]')!);
    expect(frames).toHaveLength(1);
    leave(document.body);
    expect(frames).toHaveLength(0);
    frame(); expect(c.scrollLeft).toBe(38);
  });

  it('cancels its animation frame on Escape and on unmount', () => {
    const { unmount } = render(<FlowBoard flow={flow} target="revenue:revenue_id:COUNT_DISTINCT" criticalId="revenue" graph={graph} warnings={[]} readOnly={false} selectedId={null} martIcons={{}} onSelect={vi.fn()} onChange={vi.fn()} />);
    roomy();
    grab();
    at(480);
    expect(frames).toHaveLength(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(frames).toHaveLength(0);
    grab();
    at(480);
    unmount();
    expect(cancelled).toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });
});

describe('a card reads like the Data Mart card of the Data Flow plugin', () => {
  const NOW = '2026-12-21T12:00:00Z';
  const rich = () => {
    const nodes = ids.map((id) => ({
      ...mart(id),
      contexts: id === 'users' ? [{ id: 'c1', name: 'Marketing', icon: 'campaigns' }, { id: 'c2', name: 'Finance', icon: null }] : [],
      blendable: { ...mart(id).blendable, availableSources: id === 'users' ? [{ aliasPath: 'orders', dataMartId: 'orders', title: 'Orders', isAccessibleForReporting: true }, { aliasPath: 'ads', dataMartId: 'ads', title: 'Ads', isAccessibleForReporting: true }, { aliasPath: 'ads.deep', dataMartId: 'deep', title: 'Deep', isAccessibleForReporting: true }] : [] },
    }));
    const g = fxGraph(nodes);
    g.inputs.marts = g.inputs.marts.map((m) => (m.id === 'users' || m.id === 'spare' ? {
      ...m, icon: 'users', availableForReporting: true, availableForMaintenance: true,
      contexts: m.id === 'users' ? nodes.find((n) => n.id === 'users')!.contexts : [],
      dataLastUpdated: { computedAt: NOW, dataLastUpdatedAt: NOW }, createdByUser: { userId: 'u1', fullName: 'Ann Lee' },
    } : m));
    g.inputs.projectDescription = 'Look at Users and Spare.';
    return g;
  };
  const quality = new Map([['users', { state: 'PASSED', totalChecks: 2, passedChecks: 2 }]]) as never;
  type Over = Parameters<typeof setup>[0] & { quality?: unknown; withOpen?: boolean };
  const board = (over: Over = {}) => {
    const onChange = vi.fn(); const onSelect = vi.fn(); const onOpen = vi.fn();
    // the host opens a page in a new tab: a plain click is taken over, a modified one is left to the browser
    const pageLink = (path: string) => ({ href: `https://app.owox.com${path}`, onClick: (e: { preventDefault(): void }) => { e.preventDefault(); onOpen(path); }, onAuxClick: () => undefined });
    render(<FlowBoard flow={over.flow ?? flow} target={null} criticalId="revenue" graph={over.graph ?? rich()} warnings={[]} readOnly={over.readOnly ?? false} selectedId={null} martIcons={{}}
      quality={('quality' in over ? over.quality : quality) as never} projectId="p1" pageLink={over.withOpen === false ? undefined : pageLink} onSelect={onSelect} onChange={onChange} />);
    return { onChange, onSelect, onOpen };
  };
  const foot = (card: HTMLElement) => card.querySelector('.gy-vf-foot') as HTMLElement;
  const marks = (card: HTMLElement) => [...foot(card).querySelectorAll('[data-mark]')].map((m) => m.getAttribute('data-mark'));
  const badges = (card: HTMLElement) => [...card.querySelectorAll('.gy-vf-badges > .gy-vf-badge')].map((b) => b.textContent!.trim());
  /** What assistive technology reads for a card beside its name. */
  const described = (card: HTMLElement) => document.getElementById(card.getAttribute('aria-describedby')!)!.textContent!;
  const wrapOf = (card: HTMLElement) => card.closest('.gy-vf-cardwrap') as HTMLElement;
  const OPEN = 'Open this Data Mart';

  it('has the picked icon, the title and a link to open the Data Mart in OWOX at the right of the head', () => {
    const { onOpen } = board();
    const head = el('Users').querySelector('.gy-vf-head')!;
    expect([...head.children].map((c) => c.className.toString().split(' ')[0] || c.tagName)).toEqual(['lucide', 'gy-vf-title', 'gy-vf-tool']);
    fireEvent.click(within(el('Users')).getByRole('link', { name: OPEN }));
    expect(onOpen).toHaveBeenCalledWith('/ui/p1/data-marts/users/overview');
  });

  it('shows the link on every card of the tree, the row and the suggestions, only when the host can open pages', () => {
    board();
    // six cards in the tree, Support tickets in the row and the suggested Spare
    expect(screen.getAllByRole('link', { name: OPEN })).toHaveLength(8);
    cleanup();
    board({ withOpen: false });
    expect(screen.queryByRole('link', { name: OPEN })).toBeNull();
  });

  it('a click, Enter or Space on the link opens the page and does not select the card or adopt a suggestion', () => {
    const { onOpen, onSelect, onChange } = board();
    const link = within(el('Users')).getByRole('link', { name: OPEN });
    fireEvent.keyDown(link, { key: 'Enter' }); fireEvent.keyDown(link, { key: ' ' }); fireEvent.click(link);
    expect(onSelect).not.toHaveBeenCalled();
    const spare = within(row()).getByRole('button', { name: 'Spare, suggested' });
    const spareLink = within(wrapOf(spare)).getByRole('link', { name: OPEN });
    fireEvent.click(spareLink); fireEvent.keyDown(spareLink, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledWith('/ui/p1/data-marts/spare/overview');
  });

  it('a drag that starts on the open link or the quality link does not drag the card, and one on the card itself does', () => {
    const { onChange } = board();
    const users = el('Users');
    const dt = dataTransfer();
    fireEvent.pointerDown(within(users).getByRole('link', { name: OPEN }));
    fireEvent.dragStart(users, { dataTransfer: dt });
    expect(users).not.toHaveAttribute('data-dragging');
    expect(dt.setData).not.toHaveBeenCalled();
    fireEvent.drop(el('Visitors'), { dataTransfer: dt });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.dragEnd(users, { dataTransfer: dt });
    for (const mark of ['quality']) {
      fireEvent.pointerDown(foot(users).querySelector(`[data-mark="${mark}"]`)!);
      fireEvent.dragStart(users, { dataTransfer: dt });
      expect(users).not.toHaveAttribute('data-dragging');
    }
    fireEvent.pointerDown(users.querySelector('.gy-vf-title')!);
    fireEvent.dragStart(users, { dataTransfer: dt });
    expect(users).toHaveAttribute('data-dragging');
    fireEvent.dragEnd(users, { dataTransfer: dt });
  });

  it('a grab on the contexts strip or on an info mark drags the card, only the links stop it', () => {
    board();
    const users = el('Users');
    const dt = dataTransfer();
    fireEvent.pointerDown(users.querySelector('.gy-vf-contexts')!);
    fireEvent.dragStart(users, { dataTransfer: dt });
    expect(users).toHaveAttribute('data-dragging');
    fireEvent.dragEnd(users, { dataTransfer: dt });
    fireEvent.pointerDown(foot(users).querySelector('[data-mark="shared"]')!);
    fireEvent.dragStart(users, { dataTransfer: dt });
    expect(users).toHaveAttribute('data-dragging');
    fireEvent.dragEnd(users, { dataTransfer: dt });
  });

  it('a grab that began on a link is forgotten at pointer up and at drag end', () => {
    board();
    const users = el('Users');
    const dt = dataTransfer();
    const link = within(users).getByRole('link', { name: OPEN });
    fireEvent.pointerDown(link); fireEvent.pointerUp(link);
    fireEvent.dragStart(users, { dataTransfer: dt });
    expect(users).toHaveAttribute('data-dragging');
    fireEvent.dragEnd(users, { dataTransfer: dt });
    fireEvent.pointerDown(link);
    fireEvent.dragStart(users, { dataTransfer: dt });
    expect(users).not.toHaveAttribute('data-dragging');
    fireEvent.dragEnd(users, { dataTransfer: dt });
    fireEvent.dragStart(users, { dataTransfer: dt });
    expect(users).toHaveAttribute('data-dragging');
    fireEvent.dragEnd(users, { dataTransfer: dt });
  });

  it('without a host that opens pages, the quality mark is an image with its lines as a name, and on a row card it stays inside the card', () => {
    const { onSelect } = board({ withOpen: false });
    const users = el('Users');
    const q = foot(users).querySelector('[data-mark="quality"]')!;
    expect(q.tagName).toBe('SPAN');
    expect(q).toHaveAttribute('role', 'img');
    expect(q).toHaveAttribute('aria-label', 'Passed. Data quality checks passed. 2 of 2 checks passed');
    const tickets = within(row()).getByRole('button', { name: 'Support tickets' });
    const rq = foot(tickets).querySelector('[data-mark="quality"]')!;
    expect(rq).toHaveAttribute('role', 'img');
    expect(wrapOf(tickets).querySelectorAll('.gy-vf-qlink')).toHaveLength(0);
    fireEvent.click(rq);
    expect(onSelect).toHaveBeenCalledWith('tickets');
  });

  it('a card whose quality mark is not a link carries the quality lines in its description, one with a link does not', () => {
    board({ withOpen: false });
    expect(described(within(row()).getByRole('button', { name: 'Support tickets' }))).toContain('Unknown. Data quality could not be read.');
    cleanup();
    board();
    expect(described(within(row()).getByRole('button', { name: 'Support tickets' }))).not.toContain('Data quality could not be read');
  });

  it('a tree card without a host that opens pages carries its quality lines in its description, a focused treeitem is read by name and description', () => {
    board({ withOpen: false });
    expect(described(el('Users'))).toContain('Data quality checks passed');
    cleanup();
    board();
    expect(described(el('Users'))).not.toContain('Data quality checks passed');
  });

  it('keeps only the open link and the quality link in the tab order, and the info marks out of it', () => {
    board();
    const users = el('Users');
    const stops = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('*')].filter((e) => e.tabIndex >= 0);
    expect(stops(users).map((e) => e.getAttribute('aria-label'))).toEqual([OPEN, 'Passed. Data quality checks passed. 2 of 2 checks passed']);
    for (const mark of foot(users).querySelectorAll('[data-mark]:not([data-mark="quality"])')) {
      expect((mark as HTMLElement).tabIndex).toBe(-1);
      expect(mark).not.toHaveAttribute('role');
    }
  });

  it('puts no link, button or tab stop inside a card that is a button: they sit beside it in its wrapper', () => {
    board();
    expect(document.querySelectorAll('[role="button"] button, [role="button"] a, [role="group"] button')).toHaveLength(0);
    const tickets = within(row()).getByRole('button', { name: 'Support tickets' });
    expect([...tickets.querySelectorAll<HTMLElement>('*')].filter((e) => e.tabIndex >= 0)).toHaveLength(0);
    const links = [...wrapOf(tickets).querySelectorAll<HTMLElement>('a')].map((b) => b.getAttribute('aria-label'));
    expect(links[0]).toBe(OPEN);
    expect(links[1]).toMatch(/^Unknown\./);
    expect(links).toHaveLength(2);
  });

  it('describes a card to assistive technology with its badges, freshness, contexts, sharing and people, whatever the marks do', () => {
    board();
    const text = described(el('Users'));
    for (const part of ['2 fields', 'Source tables last changed', 'Marketing, Finance', 'Shared for reporting and maintenance', 'Created by: Ann Lee']) expect(text).toContain(part);
    expect(el('Users')).toHaveAttribute('aria-label', 'Users');
  });

  it('has no key line and no primary key text: nothing metric-like or key-like', () => {
    board();
    expect(el('Users').querySelector('.gy-vf-sub')).toBeNull();
    expect(screen.queryByText(/^ID /)).toBeNull();
    expect(screen.queryByText(/no primary key/)).toBeNull();
  });

  it('puts only the field count on the badge row, with no kind, trigger or relationship badge, and the contexts elsewhere', () => {
    board();
    const users = el('Users');
    expect(badges(users)).toEqual(['2 fields']);
    expect(described(users)).not.toMatch(/Connector|trigger|relationship/);
    expect(users.querySelector('.gy-vf-badges')).toHaveClass('gy-vf-badges-row');
    expect(within(users.querySelector('.gy-vf-badges') as HTMLElement).queryByText('Marketing')).toBeNull();
    expect(badges(el('Emails'))).toEqual(['2 fields']);
  });

  it('the foot holds the quality, freshness, contexts, sharing and people, in that order', () => {
    board();
    const users = el('Users');
    expect(marks(users)).toEqual(['quality', 'freshness', 'contexts', 'shared', 'people']);
    expect(foot(users).querySelector('[title="Context: Marketing"]')).not.toBeNull();
    expect(foot(users).querySelector('[title="Context: Finance"]')).not.toBeNull();
    // the words of the bubbles
    expect(foot(users).querySelector('[data-mark="shared"]')!.textContent).toBe('Shared for reporting and maintenance');
    expect(foot(users).querySelector('[data-mark="quality"]')!.textContent).toBe('PassedData quality checks passed2 of 2 checks passed');
  });

  it('draws no quality mark while the summaries are not read, and Unknown once they were read and lack this Data Mart', () => {
    board({ quality: null });
    expect(marks(el('Users'))).not.toContain('quality');
    expect(marks(el('Emails'))).toEqual([]);
    expect(within(wrapOf(el('Users'))).queryByRole('link', { name: /Passed|Unknown/ })).toBeNull();
    cleanup();
    board();
    expect(foot(el('Emails')).querySelector('[data-mark="quality"]')).toHaveAttribute('aria-label', 'Unknown. Data quality could not be read');
  });

  it('the quality shield opens the quality page of the Data Mart, and a click on it selects nothing', () => {
    const { onOpen, onSelect } = board();
    fireEvent.click(within(foot(el('Users'))).getByRole('link', { name: /^Passed\./ }));
    expect(onOpen).toHaveBeenCalledWith('/ui/p1/data-marts/users/quality');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('a running check spins its shield', () => {
    board({ quality: new Map([['users', { state: 'RUNNING' }]]) });
    expect(foot(el('Users')).querySelector('[data-mark="quality"] svg')).toHaveClass('gy-vf-spin');
  });

  it('suggested cards, saved cards in the row and read-only members have the same parts', () => {
    board();
    const spare = within(row()).getByRole('button', { name: 'Spare, suggested' });
    expect(badges(spare)).toEqual(['2 fields']);
    expect(marks(spare)).toEqual(['quality', 'freshness', 'shared', 'people']);
    expect(wrapOf(spare).querySelectorAll('a')).toHaveLength(2);
    expect(marks(within(row()).getByRole('button', { name: 'Support tickets' }))).toContain('quality');
    cleanup();
    board({ readOnly: true });
    expect(badges(el('Users'))).toEqual(['2 fields']);
    expect(marks(el('Users'))).toContain('people');
    const group = within(row()).getByRole('group', { name: 'Spare, suggested' });
    expect(marks(group)).toContain('people');
    expect(wrapOf(group).querySelectorAll('a')).toHaveLength(2);
  });

  it('keeps the border states of the funnel: a suggestion stays dashed and no quality tone is added', () => {
    board();
    expect(within(row()).getByRole('button', { name: 'Spare, suggested' })).toHaveClass('gy-vf-suggest');
    expect(el('Users')).not.toHaveAttribute('data-tone');
  });

  it('icons that carry meaning have a name, the decorative ones are hidden from assistive technology', () => {
    board();
    const users = el('Users');
    expect(users).toHaveAttribute('aria-label', 'Users');
    for (const svg of users.querySelectorAll('svg')) expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(within(users).getByRole('link', { name: OPEN })).toBeInTheDocument();
  });

  it('opens the bubbles of a card in the first row of the canvas below it', () => {
    board();
    expect(el('Ad campaigns')).toHaveClass('gy-vf-top');
    expect(el('Users')).not.toHaveClass('gy-vf-top');
    expect(within(row()).getByRole('button', { name: 'Support tickets' })).not.toHaveClass('gy-vf-top');
  });

  it.each([
    ['contexts that are not a list', { contexts: 'x' }],
    ['owners that are not lists', { createdByUser: 'Ann', ownerUsers: 'Bob', technicalOwnerUsers: [null, 4] }],
    ['freshness with sources that are not a list', { dataLastUpdated: { computedAt: NOW, sources: 'x' } }],
  ])('a card still renders, without that part, with %s', (_name, bad) => {
    const g = rich();
    g.inputs.marts = g.inputs.marts.map((m) => (m.id === 'users' ? ({ ...m, ...bad } as never) : m));
    expect(() => board({ graph: g })).not.toThrow();
    expect(el('Users')).toBeInTheDocument();
    expect(badges(el('Users'))).toContain('2 fields');
  });

  describe('contexts', () => {
    const width = (row: number, named: number) => {
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(row);
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('gy-vf-contexts-measure') ? named : 0; });
    };
    afterEach(() => vi.restoreAllMocks());

    it('are named while the names fit', () => {
      width(200, 120);
      board();
      const c = foot(el('Users')).querySelector('.gy-vf-contexts')!;
      expect(c).not.toHaveClass('gy-vf-contexts-bare');
      expect(within(c as HTMLElement).getAllByTitle(/^Context: /).map((x) => x.textContent!.trim())).toEqual(['Marketing', 'Finance']);
    });

    it('fold into one chip with a count and the names on its bubble once they would spill', () => {
      width(60, 120);
      board();
      const c = foot(el('Users')).querySelector('.gy-vf-contexts')!;
      expect(c).toHaveClass('gy-vf-contexts-bare');
      const chip = c.querySelector('.gy-vf-contexts-count')!;
      expect(chip).toHaveTextContent(/^2/);
      expect(chip.textContent).toContain('Marketing');
      expect(chip).toHaveProperty('tabIndex', -1);
      expect(described(el('Users'))).toContain('Marketing, Finance');
    });

    it('do not rebuild their observer when the board rerenders with the same contexts', () => {
      const observed: Element[] = [];
      vi.stubGlobal('ResizeObserver', class { observe(el: Element) { observed.push(el); } disconnect() {} });
      const g = rich();
      const props = { flow, target: null, criticalId: 'revenue', graph: g, warnings: [], readOnly: false, selectedId: null, martIcons: {}, onSelect: vi.fn(), onChange: vi.fn() };
      const mine = () => observed.filter((e) => e.classList.contains('gy-vf-contexts')).length;
      const { rerender } = render(<FlowBoard {...props} />);
      const built = mine();
      expect(built).toBeGreaterThan(0);
      rerender(<FlowBoard {...props} flow={{ ...flow }} selectedId="users" />);
      rerender(<FlowBoard {...props} graph={{ ...g, nodes: g.nodes.map((n) => ({ ...n, contexts: [...n.contexts] })), inputs: { ...g.inputs, marts: g.inputs.marts.map((m) => ({ ...m, contexts: [...m.contexts] })) } }} />);
      expect(mine()).toBe(built);
      vi.unstubAllGlobals();
    });
  });
});

describe('the controls on a card', () => {
  const mk = (id: string) => fxMart(id, [pk(`${id}_id`), fxField('date', 'DATE')], [], `${id}_id`);
  const withSuggestion = () => { const g = fxGraph(ids.map(mk)); g.inputs.projectDescription = 'Look at Spare.'; return g; };
  const rowOf = () => screen.getByRole('region', { name: ROW });
  const board = (over: Parameters<typeof setup>[0] & { link?: boolean } = {}) => {
    const onChange = vi.fn(); const onSelect = vi.fn(); const onOpen = vi.fn();
    const pageLink = (path: string) => ({ href: `https://app.owox.com${path}`, onClick: () => onOpen(path), onAuxClick: () => undefined });
    render(<FlowBoard flow={over.flow ?? flow} target="revenue:revenue_id:COUNT_DISTINCT" criticalId="revenue" graph={over.graph ?? graph} warnings={[]} readOnly={over.readOnly ?? false} selectedId={null} martIcons={{}}
      projectId="p1" pageLink={over.link === false ? undefined : pageLink} onSelect={onSelect} onChange={onChange} />);
    return { onChange, onSelect, onOpen };
  };

  test('the + stays in the DOM and in the tab order, with a glyph that is drawn, not typed', () => {
    board();
    const plus = screen.getByRole('button', { name: 'Add a class that leads to Users' });
    expect(plus.tabIndex).toBe(0);
    expect(plus.textContent).toBe('');
    expect(plus.querySelector('svg')).not.toBeNull();
  });

  test('a tree card and a card in the row have a Remove button, the goal, a suggestion and a member do not', () => {
    board({ graph: withSuggestion() });
    expect(screen.getByRole('button', { name: 'Remove Users' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Support tickets' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Revenue' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove Spare/ })).toBeNull();
    cleanup();
    board({ readOnly: true });
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
  });

  test('the Remove button is beside a card that is a button, never inside it', () => {
    board();
    const tickets = within(rowOf()).getByRole('button', { name: 'Support tickets' });
    expect(tickets.querySelector('button')).toBeNull();
    expect(within(tickets.closest('.gy-vf-cardwrap') as HTMLElement).getByRole('button', { name: 'Remove Support tickets' })).toBeInTheDocument();
  });

  test('Remove asks first, then removes the class and its links, and never selects the card or starts a drag', () => {
    const { onChange, onSelect } = board();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Users' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Remove Users?');
    expect(dialog).toHaveTextContent('The classes that lead to it move to the row below the canvas.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Users' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    const next = onChange.mock.calls[0]![0] as FlowSettings;
    expect(next.classes.map((c) => c.id)).not.toContain('users');
    expect(next.links.some((l) => l.from.classId === 'users' || l.to.classId === 'users')).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
    const x = screen.queryByRole('button', { name: 'Remove Visitors' });
    expect(x).not.toBeNull();
    expect(x!.closest('[draggable="true"]')).toBeNull();
  });

  test('the + on a card also offers a saved class in the row, with a hint, and the row + still offers only Data Marts with no class', () => {
    board({ graph: withSuggestion() });
    fireEvent.click(screen.getByRole('button', { name: 'Add a class that leads to Users' }));
    const items = within(screen.getByRole('menu', { name: 'Pick a Data Mart' })).getAllByRole('menuitem');
    const tickets = items.find((m) => m.textContent?.startsWith('Tickets'))!;
    expect(tickets).toHaveTextContent('In the row below');
    expect(items.find((m) => m.textContent === 'Spare')).toBeDefined();
    expect(items.some((m) => m.textContent?.startsWith('Users'))).toBe(false);
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search Data Marts' }), { key: 'Escape' });
    cleanup();
    board({ graph: withSuggestion() });
    fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
    const row = within(screen.getByRole('menu', { name: 'Pick a Data Mart' })).getAllByRole('menuitem').map((m) => m.textContent);
    expect(row).toContain('Spare');
    expect(row.some((t) => t?.startsWith('Tickets'))).toBe(false);
  });

  test('a Data Mart with two saved classes in the row, or a second class on the goal Data Mart, is not offered by the +', () => {
    const f: FlowSettings = { ...flow, classes: [...flow.classes, { ...cls('tickets2', 'Tickets again', 0), entityMartId: 'tickets' }, { ...cls('revenue2', 'Revenue legacy', 1), entityMartId: 'revenue' }, cls('partners2', 'Partners copy', 2)] };
    board({ flow: f });
    fireEvent.click(screen.getByRole('button', { name: 'Add a class that leads to Users' }));
    const titles = within(screen.getByRole('menu', { name: 'Pick a Data Mart' })).getAllByRole('menuitem').map((m) => m.textContent);
    expect(titles.some((t) => t?.startsWith('Tickets'))).toBe(false);
    expect(titles.some((t) => t?.startsWith('Revenue'))).toBe(false);
    expect(titles.some((t) => t?.startsWith('Partners'))).toBe(false);
  });

  test('picking from a + a Data Mart that already has a saved class in the row links that class, no second one', () => {
    const { onChange } = board();
    fireEvent.click(screen.getByRole('button', { name: 'Add a class that leads to Users' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'Pick a Data Mart' })).getByRole('menuitem', { name: /^Tickets/ }));
    const next = onChange.mock.calls[0]![0] as FlowSettings;
    expect(next.classes).toHaveLength(flow.classes.length);
    // the saved class is the one that leads to the card, with its id and metrics as saved
    expect(next.classes.find((c) => c.id === 'tickets')).toEqual({ ...flow.classes.find((c) => c.id === 'tickets')!, order: expect.any(Number) });
    expect(next.links).toContainEqual(expect.objectContaining({ from: { classId: 'tickets', metricId: null }, to: { classId: 'users', metricId: null } }));
  });

  test('the link opens a new tab: a real anchor, and a plain click goes through the host', () => {
    const { onOpen } = board();
    const a = within(screen.getAllByRole('treeitem').find((t) => t.getAttribute('aria-label') === 'Users')!).getByRole('link', { name: 'Open this Data Mart' });
    expect(a).toHaveAttribute('href', 'https://app.owox.com/ui/p1/data-marts/users/overview');
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveAttribute('rel', 'noreferrer');
    fireEvent.click(a);
    expect(onOpen).toHaveBeenCalledWith('/ui/p1/data-marts/users/overview');
  });

  test('the real page linker, with a fake host, opens the same page the main canvas card opens in a new tab', () => {
    const openExternal = vi.fn(async () => undefined);
    const ui = { link: (p: string) => ({ href: `https://eu.owox.test${p}`, onClick: () => undefined }), openExternal };
    render(<FlowBoard flow={flow} target="revenue:revenue_id:COUNT_DISTINCT" criticalId="revenue" graph={graph} warnings={[]} readOnly={false} selectedId={null} martIcons={{}} projectId="p1" pageLink={pageLinker(ui)} onSelect={vi.fn()} onChange={vi.fn()} />);
    const a = within(screen.getAllByRole('treeitem').find((t) => t.getAttribute('aria-label') === 'Users')!).getByRole('link', { name: 'Open this Data Mart' });
    expect(a).toHaveAttribute('href', 'https://eu.owox.test/ui/p1/data-marts/users/overview');
    fireEvent.click(a, { ctrlKey: true });
    expect(openExternal).toHaveBeenCalledWith('https://eu.owox.test/ui/p1/data-marts/users/overview');
    fireEvent(a, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    expect(openExternal).toHaveBeenCalledTimes(2);
  });

  test('Remove computes the removal on confirm, from the flow as it is then', () => {
    const onChange = vi.fn();
    const props = { target: 'revenue:revenue_id:COUNT_DISTINCT', criticalId: 'revenue', graph, warnings: [], readOnly: false, selectedId: null, martIcons: {}, projectId: 'p1', onSelect: vi.fn(), onChange };
    const { rerender } = render(<FlowBoard flow={flow} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Users' }));
    const later: FlowSettings = { ...flow, classes: flow.classes.map((c) => (c.id === 'partners' ? { ...c, name: 'Partners renamed' } : c)) };
    rerender(<FlowBoard flow={later} {...props} />);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    const next = onChange.mock.calls[0]![0] as FlowSettings;
    expect(next.classes.find((c) => c.id === 'partners')!.name).toBe('Partners renamed');
    expect(next.classes.map((c) => c.id)).not.toContain('users');
  });

  test('a class in the row gets the row wording in the Remove dialog, a tree card its own', () => {
    board();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Support tickets' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Support tickets and its metrics will be removed.');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Users' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The classes that lead to it move to the row below the canvas.');
  });

  test('after Remove is confirmed focus goes to the next card, or to the row + Add class when none is left', () => {
    const Host = () => {
      const [f, setF] = useState(flow);
      return <FlowBoard flow={f} target="revenue:revenue_id:COUNT_DISTINCT" criticalId="revenue" graph={graph} warnings={[]} readOnly={false} selectedId={null} martIcons={{}} projectId="p1" onSelect={vi.fn()} onChange={setF} />;
    };
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Users' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    expect(document.activeElement).toBe(document.querySelector('[data-class-id="visitors"]'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Support tickets' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    // Support tickets was last in board order, so focus goes to the row's + Add class
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add class' }));
  });

  test('a Remove dialog closes when its class is gone from the flow', () => {
    const props = { target: 'revenue:revenue_id:COUNT_DISTINCT', criticalId: 'revenue', graph, warnings: [], readOnly: false, selectedId: null, martIcons: {}, projectId: 'p1', onSelect: vi.fn(), onChange: vi.fn() };
    const { rerender } = render(<FlowBoard flow={flow} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Support tickets' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    rerender(<FlowBoard flow={{ ...flow, classes: flow.classes.filter((c) => c.id !== 'tickets'), links: [] }} {...props} />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // the class coming back later does not bring the dialog back
    rerender(<FlowBoard flow={flow} {...props} />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('a refused removal leaves no focus move behind for a later change', () => {
    const props = { target: 'revenue:revenue_id:COUNT_DISTINCT', criticalId: 'revenue', graph, warnings: [], readOnly: false, selectedId: null, martIcons: {}, projectId: 'p1', onSelect: vi.fn(), onChange: vi.fn() };
    const { rerender } = render(<FlowBoard flow={flow} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Users' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    // the parent refused: the flow is unchanged, then an unrelated change arrives
    const later: FlowSettings = { ...flow, classes: flow.classes.map((c) => (c.id === 'partners' ? { ...c, name: 'Partners renamed' } : c)) };
    rerender(<FlowBoard flow={later} {...props} />);
    expect(document.activeElement).not.toBe(document.querySelector('[data-class-id="visitors"]'));
  });
});
