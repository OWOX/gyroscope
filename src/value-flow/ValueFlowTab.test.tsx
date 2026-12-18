import { fireEvent, render, screen, within } from '../test-host';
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
const metric = (martId: string, field: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:COUNT_DISTINCT`, name, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: true, ...over });
const cls = (id: string, name: string, mart: string, stageId: string, order: number, metrics: FlowMetric[]): FlowClass => ({ id, name, entityMartId: mart, stageId, order, metrics });

const flow: FlowSettings = {
  stages: [{ id: 's1', name: 'Reach' }, { id: 's2', name: 'Users' }, { id: 's3', name: 'Profit' }],
  classes: [
    cls('a', 'Visitors', 'users', 's1', 0, [metric('users', 'user_id', 'Visits')]),
    cls('b', 'Buyers', 'orders', 's2', 0, [metric('orders', 'order_id', 'Orders', { plan: {} as never })]),
    cls('c', 'Deals', 'deals', 's2', 1, [metric('deals', 'deal_id', 'Deals created')]),
  ],
  links: [{ id: 'l1', from: { classId: 'a', metricId: 'users:user_id:COUNT_DISTINCT' }, to: { classId: 'b', metricId: 'orders:order_id:COUNT_DISTINCT' }, name: 'Visit → buyer' }],
};

const setup = (over: Partial<ValueFlowState> = {}, f: FlowSettings = flow) => {
  const edit = vi.fn();
  const open = vi.fn();
  const state: ValueFlowState = { draft: { flow: f }, target: 'orders:order_id:COUNT_DISTINCT', goal: null, setTarget: vi.fn(), saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit, open, notice: null, ...over };
  render(<ValueFlowTab state={state} martIcons={{}} panel={(id, close) => <div><span>panel {id}</span><button onClick={close}>close panel</button></div>} />);
  return { edit, open };
};

test('draws a column per stage and a card per class in order', () => {
  const { open } = setup();
  expect(open).toHaveBeenCalledTimes(1);
  for (const n of ['Reach', 'Users', 'Profit']) expect(screen.getByText(n, { selector: 'b' })).toBeInTheDocument();
  const cards = screen.getAllByRole('button', { name: /^(Visitors|Buyers|Deals)$/ });
  expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['Visitors', 'Buyers', 'Deals']);
  expect(within(cards[0]!).getByText('ID user_id', { exact: false })).toBeInTheDocument();
  expect(within(screen.getByRole('button', { name: 'Buyers' })).getByText('★')).toBeInTheDocument();
});

test('draws one arrow per link with its name', () => {
  setup();
  expect(screen.getByText('Visit → buyer')).toBeInTheDocument();
  const arrow = document.querySelector('[data-from="a"][data-to="b"]');
  expect(arrow).not.toBeNull();
  expect(document.querySelectorAll('[data-from]')).toHaveLength(1);
});

test('a card with a missing fact field shows its warning', () => {
  setup({ warnings: [{ classId: 'a', metricId: 'm', text: "gone isn't in Users any more" }, { classId: null, text: "The flow doesn't start with cost" }] });
  const card = screen.getByRole('button', { name: 'Visitors' });
  expect(within(card).getByText("gone isn't in Users any more")).toBeInTheDocument();
  expect(card).toHaveAttribute('data-warn', 'true');
  expect(screen.getByText("The flow doesn't start with cost")).toBeInTheDocument();
});

test('shows the skipped notice and the state notice', () => {
  setup({ skipped: ['Ad Costs'], notice: 'Hello notice' });
  expect(screen.getByText('Not added: Ad Costs has no single primary key')).toBeInTheDocument();
  expect(screen.getByText('Hello notice')).toBeInTheDocument();
});

test('adding a class lists only entity candidates', () => {
  setup();
  fireEvent.click(screen.getAllByRole('button', { name: '+ Add class' })[1]!);
  const list = screen.getByRole('menu', { name: 'Pick a Data Mart' });
  expect(within(list).queryAllByRole('menuitem')).toHaveLength(0);
  expect(within(list).getByText('No Data Marts left with exactly one primary key')).toBeInTheDocument();
});

test('adding a class from a candidate adds it with its unique count', () => {
  const small: FlowSettings = { ...flow, classes: [flow.classes[0]!], links: [] };
  const { edit } = setup({}, small);
  fireEvent.click(screen.getAllByRole('button', { name: '+ Add class' })[1]!);
  const list = screen.getByRole('menu', { name: 'Pick a Data Mart' });
  expect(within(list).queryByText('Nokey')).toBeNull();
  fireEvent.click(within(list).getByRole('menuitem', { name: /Orders/ }));
  const next = edit.mock.calls[0]![0].flow as FlowSettings;
  const added = next.classes.find((c) => c.entityMartId === 'orders')!;
  expect(added.name).toBe('Orders');
  expect(added.stageId).toBe('s1');
  expect(added.metrics[0]!.fact.measure).toEqual({ field: 'order_id', fn: 'COUNT_DISTINCT' });
});

test('dragging from a handle to another class creates a named link', () => {
  const { edit } = setup();
  fireEvent.pointerDown(screen.getByLabelText('Link from Buyers'));
  fireEvent.pointerUp(screen.getByRole('button', { name: 'Deals' }));
  const next = edit.mock.calls[0]![0].flow as FlowSettings;
  expect(next.links).toHaveLength(2);
  expect(next.links[1]).toMatchObject({ from: { classId: 'b', metricId: 'orders:order_id:COUNT_DISTINCT' }, to: { classId: 'c', metricId: 'deals:deal_id:COUNT_DISTINCT' }, name: 'Orders → Deals created' });
});

test('a refused link announces why and changes nothing', () => {
  const { edit } = setup();
  fireEvent.pointerDown(screen.getByLabelText('Link from Buyers'));
  fireEvent.pointerUp(screen.getByRole('button', { name: 'Visitors' }));
  expect(edit).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('Links go to the right, or down inside a column');
});

test('moving a card to another column calls edit with new stageId and order', () => {
  const { edit } = setup();
  fireEvent.dragStart(screen.getByRole('button', { name: 'Deals' }));
  fireEvent.drop(screen.getByTestId('col-s3'));
  const next = edit.mock.calls[0]![0].flow as FlowSettings;
  expect(next.classes.find((c) => c.id === 'c')).toMatchObject({ stageId: 's3', order: 0 });
});

test('dropping on a card inserts before it and renumbers the column', () => {
  const { edit } = setup();
  fireEvent.dragStart(screen.getByRole('button', { name: 'Deals' }));
  fireEvent.drop(screen.getByRole('button', { name: 'Buyers' }));
  const next = edit.mock.calls[0]![0].flow as FlowSettings;
  const col = next.classes.filter((c) => c.stageId === 's2').sort((x, y) => x.order - y.order).map((c) => c.id);
  expect(col).toEqual(['c', 'b']);
});

test('clicking a card opens the panel and Escape closes it', () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'Buyers' }));
  expect(screen.getByText('panel b')).toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Buyers' }), { key: 'Escape' });
  expect(screen.queryByText('panel b')).toBeNull();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Deals' }), { key: 'Enter' });
  expect(screen.getByText('panel c')).toBeInTheDocument();
});

test('a column menu removes only an empty column and keeps at least two', () => {
  const { edit } = setup({}, { ...flow, stages: [...flow.stages, { id: 's4', name: 'Spare' }] });
  expect(screen.getAllByRole('button', { name: /^Column menu/ })).toHaveLength(4);
  fireEvent.click(screen.getByRole('button', { name: 'Column menu Reach' }));
  expect(screen.queryByRole('menuitem', { name: 'Remove' })).toBeNull();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Column menu Spare' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
  expect((edit.mock.calls[0]![0].flow as FlowSettings).stages.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
});

test('add column after inserts a stage', () => {
  const { edit } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Column menu Reach' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add column after' }));
  const stages = (edit.mock.calls[0]![0].flow as FlowSettings).stages;
  expect(stages).toHaveLength(4);
  expect(stages[0]!.id).toBe('s1');
  expect(stages[2]!.id).toBe('s2');
});

test('members see no add buttons or handles', () => {
  setup({ readOnly: true });
  expect(screen.queryByRole('button', { name: '+ Add class' })).toBeNull();
  expect(screen.queryByLabelText(/^Link from/)).toBeNull();
  expect(screen.queryByRole('button', { name: /^Column menu/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Buyers' }));
  expect(screen.getByText('panel b')).toBeInTheDocument();
});

test('a move that would turn a link backward is refused and changes nothing', () => {
  const { edit } = setup();
  fireEvent.dragStart(screen.getByRole('button', { name: 'Buyers' }));
  fireEvent.drop(screen.getByRole('button', { name: 'Visitors' }));
  expect(edit).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('This move would turn a link backward');
});
