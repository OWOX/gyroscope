import { cleanup, fireEvent, render, screen, within } from '../test-host';
import { useState } from 'react';
import { vi } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ValueFlowState } from '../setup/useSetup';
import { ValueFlowTab } from './ValueFlowTab';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const users = fxMart('users', [pk('user_id'), fxField('created_at', 'DATE')], [], 'user_id');
const orders = fxMart('orders', [pk('order_id'), fxField('date', 'DATE')], [], 'order_id');
const deals = fxMart('deals', [pk('deal_id'), fxField('date', 'DATE')], [], 'deal_id');
const noKey = fxMart('nokey', [fxField('x', 'STRING')]);
const graph = fxGraph([users, orders, deals, noKey]);

const fact = (martId: string, field: string) => ({ martId, measure: { field, fn: 'COUNT_DISTINCT' as const }, dateField: 'date', kind: 'flow' as const, alias: field });
const metric = (martId: string, field: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:COUNT_DISTINCT`, name, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false, ...over });
const cls = (id: string, name: string, mart: string, order: number, metrics: FlowMetric[]): FlowClass => ({ id, name, entityMartId: mart, order, metrics, dimensions: [] });

const DID = 'deals:deal_id:COUNT_DISTINCT';
const dealsGoal = { ...fact('deals', 'deal_id'), plan: null };
/** Visitors leads to Buyers, which leads to Deals; with `dealsGoal` Deals is the critical class. */
const flow: FlowSettings = {
  classes: [
    cls('a', 'Visitors', 'users', 0, [metric('users', 'user_id', 'Visits')]),
    cls('b', 'Buyers', 'orders', 0, [metric('orders', 'order_id', 'Orders', { plan: {} as never })]),
    cls('c', 'Deals', 'deals', 0, [metric('deals', 'deal_id', 'Deals created')]),
  ],
  links: [
    { id: 'l1', from: { classId: 'a', metricId: 'users:user_id:COUNT_DISTINCT' }, to: { classId: 'b', metricId: 'orders:order_id:COUNT_DISTINCT' }, name: 'Visit → buyer' },
    { id: 'l2', from: { classId: 'b', metricId: null }, to: { classId: 'c', metricId: null }, name: '' },
  ],
};

const setup = (over: Partial<ValueFlowState> = {}, f: FlowSettings = flow) => {
  const edit = vi.fn();
  const open = vi.fn();
  const state: ValueFlowState = { draft: { flow: f }, target: DID, goal: dealsGoal, setTarget: vi.fn(), saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit, open, notice: null, ...over };
  render(<ValueFlowTab state={state} martIcons={{}} panel={(id, close) => <div><span>panel {id}</span><button onClick={close}>close panel</button></div>} />);
  return { edit, open };
};

test('draws a card per class in the tree, with the target starred', () => {
  const { open } = setup();
  expect(open).toHaveBeenCalledTimes(1);
  const cards = screen.getAllByRole('treeitem', { name: /^(Visitors|Buyers|Deals)$/ });
  expect(cards.map((c) => c.getAttribute('aria-label')).sort()).toEqual(['Buyers', 'Deals', 'Visitors']);
  expect(within(screen.getByRole('treeitem', { name: 'Visitors' })).getByText('ID user_id', { exact: false })).toBeInTheDocument();
  expect(within(screen.getByRole('treeitem', { name: 'Deals' })).getByText('★')).toBeInTheDocument();
  expect(screen.queryByText(/Not in the tree yet/)).toBeNull();
});

test('places each card in the grid column of its distance from the critical class', () => {
  setup();
  const col = (id: string) => (document.querySelector(`[data-class-id="${id}"]`)!.parentElement as HTMLElement).style.gridColumnStart;
  expect([col('a'), col('b'), col('c')]).toEqual(['1', '2', '3']);
});

test('draws one arrow per link between placed classes, with its name when set', () => {
  setup();
  expect(screen.getByText('Visit → buyer')).toBeInTheDocument();
  expect(document.querySelector('[data-from="a"][data-to="b"]')).not.toBeNull();
  expect(document.querySelector('[data-from="b"][data-to="c"]')).not.toBeNull();
  expect(document.querySelectorAll('[data-from]')).toHaveLength(2);
  expect(document.querySelectorAll('.gy-vf-pill')).toHaveLength(1);
});

test('classes with no path to the critical class sit in the tray, and the ones that lead to a tray class ride in its count', () => {
  const loose: FlowSettings = {
    ...flow,
    classes: [...flow.classes, cls('d', 'Leads', 'orders2', 0, []), cls('e', 'Tickets', 'tickets', 1, [])],
    links: [...flow.links, { id: 'l3', from: { classId: 'd', metricId: null }, to: { classId: 'e', metricId: null }, name: '' }],
  };
  setup({}, loose);
  const section = screen.getByRole('region', { name: 'Not in the tree yet' });
  expect(within(section).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Tickets', '+ Add class']);
  expect(within(section).getByText('+1 cause')).toBeInTheDocument();
  expect(document.querySelectorAll('[data-from]')).toHaveLength(2);
});

test('with no critical class every class is not in the tree yet', () => {
  setup({ goal: null, target: null });
  expect(within(screen.getByRole('list')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Deals']);
  expect(screen.getByText('+2 causes')).toBeInTheDocument();
  expect(screen.getByText('Star the target metric to set the Company level critical class')).toBeInTheDocument();
  expect(document.querySelectorAll('[data-from]')).toHaveLength(0);
});

test('a card with a missing fact field shows its warning', () => {
  setup({ warnings: [{ classId: 'a', metricId: 'm', text: "gone isn't in Users any more" }, { classId: null, text: 'The main canvas shows 7 classes; not shown: K7' }] });
  const card = screen.getByRole('treeitem', { name: 'Visitors' });
  expect(within(card).getByText("gone isn't in Users any more")).toBeInTheDocument();
  expect(card).toHaveAttribute('data-warn', 'true');
  expect(screen.getByText('The main canvas shows 7 classes; not shown: K7')).toBeInTheDocument();
});

test('shows the skipped notice and the state notice', () => {
  setup({ skipped: ['Ad Costs'], notice: 'Hello notice' });
  expect(screen.getByText('Not added: Ad Costs has no single primary key')).toBeInTheDocument();
  expect(screen.getByText('Hello notice')).toBeInTheDocument();
});

test('adding a class lists only entity candidates', () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
  const list = screen.getByRole('menu', { name: 'Pick a Data Mart' });
  expect(within(list).queryAllByRole('menuitem')).toHaveLength(0);
  expect(within(list).getByText('No Data Marts left with exactly one primary key')).toBeInTheDocument();
});

test('adding a class from a candidate adds it unplaced, with its unique count', () => {
  const small: FlowSettings = { ...flow, classes: [flow.classes[0]!], links: [] };
  const { edit } = setup({}, small);
  fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
  const list = screen.getByRole('menu', { name: 'Pick a Data Mart' });
  expect(within(list).queryByText('Nokey')).toBeNull();
  fireEvent.click(within(list).getByRole('menuitem', { name: /Orders/ }));
  const next = edit.mock.calls[0]![0].flow as FlowSettings;
  const added = next.classes.find((c) => c.entityMartId === 'orders')!;
  expect(added.name).toBe('Orders');
  expect(Object.keys(added).sort()).toEqual(['dimensions', 'entityMartId', 'id', 'metrics', 'name', 'order']);
  expect(added.order).toBe(1);
  expect(added.dimensions).toEqual([]);
  expect(added.metrics[0]!.recommended).toBe(false);
  expect(added.metrics[0]!.fact.measure).toEqual({ field: 'order_id', fn: 'COUNT_DISTINCT' });
  expect(next.links).toEqual([]);
});

test('clicking a card opens the class in a sheet titled with its name, and Escape closes it', () => {
  setup();
  fireEvent.click(screen.getByRole('treeitem', { name: 'Buyers' }));
  const sheet = screen.getByRole('dialog', { name: 'Buyers' });
  expect(within(sheet).getByText('Class of the value tree')).toBeInTheDocument();
  expect(within(sheet).getByText('panel b')).toBeInTheDocument();
  expect(document.querySelector('aside')).toBeNull();
  fireEvent.keyDown(sheet, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.keyDown(screen.getByRole('treeitem', { name: 'Deals' }), { key: 'Enter' });
  const critical = screen.getByRole('dialog', { name: 'Deals' });
  expect(within(critical).getByText('Company level critical class')).toBeInTheDocument();
});

test('the sheet closes from its X, and focus goes back to the card', () => {
  setup();
  const card = screen.getByRole('treeitem', { name: 'Buyers' });
  fireEvent.click(card);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(card).toHaveFocus();
});

test('the panel can close the sheet', () => {
  setup();
  fireEvent.click(screen.getByRole('treeitem', { name: 'Buyers' }));
  fireEvent.click(screen.getByRole('button', { name: 'close panel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('admins read the tree hint; members read the short one', () => {
  setup();
  expect(screen.getByText('Drag a class onto the class it leads to, or drag either end of an arrow to another card. Click a card to edit it.')).toBeInTheDocument();
  expect(screen.queryByText('Drag each class onto the class it leads to')).toBeNull();
  cleanup();
  setup({ readOnly: true });
  expect(screen.getByText('Click a card to see its metrics.')).toBeInTheDocument();
});

test('members see no add buttons', () => {
  setup({ readOnly: true });
  expect(screen.queryByRole('button', { name: '+ Add class' })).toBeNull();
  fireEvent.click(screen.getByRole('treeitem', { name: 'Buyers' }));
  expect(screen.getByText('panel b')).toBeInTheDocument();
});

test('with every class but the critical one in the tray, admins read the one-line hint', () => {
  setup({}, { ...flow, links: [] });
  expect(screen.getByText('Drag each class onto the class it leads to')).toBeInTheDocument();
  cleanup();
  setup({ readOnly: true }, { ...flow, links: [] });
  expect(screen.queryByText('Drag each class onto the class it leads to')).toBeNull();
});

/** A tab that keeps its own draft, so the cards really move when the panel edits the flow. */
const Stateful = ({ onPanel }: { onPanel: (edit: (f: FlowSettings) => void, close: () => void, id: string) => React.ReactNode }) => {
  const [f, setF] = useState(flow);
  const state: ValueFlowState = { draft: { flow: f }, target: DID, goal: dealsGoal, setTarget: vi.fn(), saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit: (d) => setF(d.flow), open: vi.fn(), notice: null };
  return <ValueFlowTab state={state} martIcons={{}} panel={(id, close) => onPanel((next) => state.edit({ flow: next }), close, id)} />;
};

test('a card that moved into the free zone while the sheet was open gets focus back on close', () => {
  render(<Stateful onPanel={(edit) => <button onClick={() => edit({ ...flow, links: flow.links.filter((l) => l.id !== 'l1') })}>unlink</button>} />);
  const before = screen.getByRole('treeitem', { name: 'Visitors' });
  fireEvent.click(before);
  fireEvent.click(screen.getByRole('button', { name: 'unlink' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  const after = screen.getByRole('button', { name: 'Visitors' });
  expect(after).not.toBe(before);
  expect(after).toHaveFocus();
});

test('after the class is removed, focus goes to the Add class card', () => {
  render(<Stateful onPanel={(edit) => <button onClick={() => edit({ classes: flow.classes.filter((c) => c.id !== 'a'), links: flow.links.filter((l) => l.id !== 'l1') })}>remove</button>} />);
  fireEvent.click(screen.getByRole('treeitem', { name: 'Visitors' }));
  fireEvent.click(screen.getByRole('button', { name: 'remove' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: '+ Add class' })).toHaveFocus();
});
