import { fireEvent, render, screen, within } from '../test-host';
import { useState } from 'react';
import { vi } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ValueFlowState } from '../setup/useSetup';
import { ClassPanel } from './ClassPanel';
import type { FlowClass, FlowMetric, FlowSettings } from './types';
import type { FlowDraft } from './writeBack';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('created_at', 'DATE')], [{ aliasPath: 'orders', dataMartId: 'orders' }], 'user_id');
const orders = fxMart('orders', [pk('order_id'), fxField('amount', 'NUMERIC'), fxField('date', 'DATE')], [], 'order_id');
const deals = fxMart('deals', [pk('deal_id'), fxField('date', 'DATE')], [], 'deal_id');
const leads = fxMart('leads', [pk('lead_id'), fxField('date', 'DATE')], [], 'lead_id');
const graph = fxGraph([users, orders, deals, leads]);

const fact = (martId: string, field: string, dateField = 'date') => ({ martId, measure: { field, fn: 'COUNT_DISTINCT' as const }, dateField, kind: 'flow' as const, alias: field });
const metric = (martId: string, field: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:COUNT_DISTINCT`, name, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: false, ...over });
const cls = (id: string, name: string, mart: string, stageId: string, order: number, metrics: FlowMetric[]): FlowClass => ({ id, name, entityMartId: mart, stageId, order, metrics });
const UID = 'users:user_id:COUNT_DISTINCT';
const OID = 'orders:order_id:COUNT_DISTINCT';

const flow = (): FlowSettings => ({
  stages: [{ id: 's1', name: 'Reach' }, { id: 's2', name: 'Users' }, { id: 's3', name: 'Profit' }],
  classes: [
    cls('a', 'Visitors', 'users', 's1', 0, [metric('users', 'user_id', 'Users', { fact: fact('users', 'user_id', 'created_at') })]),
    cls('b', 'Buyers', 'orders', 's2', 0, [metric('orders', 'order_id', 'Orders')]),
    cls('c', 'Deals', 'deals', 's2', 1, [metric('deals', 'deal_id', 'Deals created')]),
  ],
  links: [{ id: 'l1', from: { classId: 'a', metricId: UID }, to: { classId: 'b', metricId: OID }, name: 'Visit → buyer' }],
});

const setup = (classId: string, over: Partial<ValueFlowState> = {}, f: FlowSettings = flow(), target: string | null = null) => {
  const edit = vi.fn<(d: FlowDraft) => void>();
  const onClose = vi.fn();
  const setTarget = vi.fn<(id: string) => void>();
  const onOpenSetup = vi.fn();
  const state: ValueFlowState = { draft: { flow: f }, target, goal: null, saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit, setTarget, open: vi.fn(), notice: null, ...over };
  render(<ClassPanel state={state} classId={classId} onClose={onClose} onOpenSetup={onOpenSetup} />);
  return { edit, onClose, setTarget, onOpenSetup };
};
const last = (edit: ReturnType<typeof setup>['edit']) => edit.mock.calls.at(-1)![0];
const opts = (el: HTMLElement) => within(el).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);

test('renaming the class edits the draft', () => {
  const { edit } = setup('a');
  fireEvent.change(screen.getByLabelText('Class name'), { target: { value: 'Site visitors' } });
  expect(last(edit).flow.classes.find((c) => c.id === 'a')!.name).toBe('Site visitors');
});

test('fact Data Mart options are the entity mart and its joined marts only', () => {
  setup('a');
  expect(opts(screen.getByLabelText('Fact Data Mart of Users'))).toEqual(['users', 'orders']);
});

test('the star is disabled for a joined-mart metric and calls setTarget otherwise', () => {
  const f = flow();
  f.classes[0]!.metrics.push(metric('orders', 'amount', 'Joined', { id: 'orders:amount:SUM', fact: { ...fact('orders', 'amount'), measure: { field: 'amount', fn: 'SUM' } } }));
  const { edit, setTarget } = setup('a', {}, f);
  expect(screen.getByRole('button', { name: 'Target metric: Joined' })).toBeDisabled();
  expect(screen.getByText('Shows on the main canvas once the flow view ships')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Target metric: Users' }));
  expect(setTarget).toHaveBeenCalledWith(UID);
  expect(edit).not.toHaveBeenCalled();
});

test('clicking the star on another metric calls setTarget', () => {
  const f = flow();
  f.classes[0]!.metrics.push(metric('users', 'ltv', 'LTV', { id: 'users:ltv:SUM', fact: { ...fact('users', 'ltv', 'created_at'), measure: { field: 'ltv', fn: 'SUM' } } }));
  const { setTarget } = setup('a', {}, f, UID);
  fireEvent.click(screen.getByRole('button', { name: 'Target metric: LTV' }));
  expect(setTarget).toHaveBeenCalledWith('users:ltv:SUM');
});

test("the star metric's plan and fact are read-only with Set in Setup, Goal", () => {
  const { onOpenSetup } = setup('a', {}, flow(), UID);
  for (const l of ['Fact Data Mart of Users', 'Fact field of Users', 'Aggregation of Users', 'Fact date field of Users', 'Plan of Users Data Mart']) expect(screen.queryByLabelText(l)).toBeNull();
  expect(screen.queryByLabelText('Name of Users')).toBeNull();
  // format and On the card stay editable
  expect(screen.getByLabelText('Format of Users')).toBeEnabled();
  expect(screen.getByLabelText('On the card: Users')).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Set in Setup, Goal' }));
  expect(onOpenSetup).toHaveBeenCalledTimes(1);
});

test('a metric that is not the star keeps editable fact fields and has no Set in Setup line', () => {
  setup('a', {}, flow(), 'x:y:SUM');
  expect(screen.getByLabelText('Fact field of Users')).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Set in Setup, Goal' })).toBeNull();
});

test('clicking the star of the current target refuses and says why', () => {
  const { edit } = setup('a', {}, flow(), UID);
  fireEvent.click(screen.getByRole('button', { name: 'Target metric: Users' }));
  expect(edit).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('The business needs a target metric. Star another metric to move it.');
});

describe('edits that would leave the target ineligible are refused', () => {
  const refused = (edit: ReturnType<typeof setup>['edit']) => { expect(edit).not.toHaveBeenCalled(); expect(screen.getByRole('status')).toHaveTextContent('Move the target metric first'); };
  test('entity Data Mart changed', () => {
    const { edit } = setup('a', {}, flow(), UID);
    fireEvent.change(screen.getByLabelText('Entity Data Mart'), { target: { value: 'leads' } });
    refused(edit);
  });
  test('target metric removed', () => {
    const { edit } = setup('a', {}, flow(), UID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove metric Users' }));
    refused(edit);
  });
  test('its class removed', () => {
    const { edit } = setup('a', {}, flow(), UID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    refused(edit);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

test('focus stays on the aggregation select after changing it', () => {
  const f = flow();
  f.classes[0]!.metrics[0]!.fact.measure.fn = 'COUNT';
  f.classes[0]!.metrics[0]!.id = 'users:user_id:COUNT';
  const Host = () => {
    const [d, setD] = useState<FlowDraft>({ flow: f });
    const state: ValueFlowState = { draft: d, target: null, goal: null, setTarget: vi.fn(), saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit: setD, open: vi.fn(), notice: null };
    return <ClassPanel state={state} classId="a" onClose={vi.fn()} />;
  };
  render(<Host />);
  const sel = screen.getByLabelText('Aggregation of Users');
  sel.focus();
  fireEvent.change(sel, { target: { value: 'COUNT_DISTINCT' } });
  expect(screen.getByLabelText('Aggregation of Users')).toBe(sel);
  expect(document.activeElement).toBe(sel);
});

test('a fourth On the card is disabled', () => {
  const f = flow();
  f.classes[0]!.metrics = ['one', 'two', 'three', 'four'].map((n, i) => metric('users', `f${i}`, n, { onCard: i < 3 }));
  setup('a', {}, f);
  expect(screen.getByLabelText('On the card: four')).toBeDisabled();
  expect(screen.getByLabelText('On the card: one')).toBeEnabled();
});

test('Add link offers only allowed targets and stores the metric pair', () => {
  const { edit } = setup('b');
  fireEvent.click(screen.getByRole('button', { name: '+ Add link' }));
  // Visitors is to the left, so only Deals is allowed
  expect(screen.getByLabelText('Link to class')).toHaveValue('c');
  expect(opts(screen.getByLabelText('Link to class'))).toEqual(['c']);
  fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
  const l = last(edit).flow.links.find((x) => x.from.classId === 'b')!;
  expect(l.from).toEqual({ classId: 'b', metricId: OID });
  expect(l.to).toEqual({ classId: 'c', metricId: 'deals:deal_id:COUNT_DISTINCT' });
});

test('Remove class removes its links after confirming', () => {
  const { edit, onClose } = setup('b', {}, flow(), 'x:y:SUM');
  fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
  expect(edit).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
  const d = last(edit);
  expect(d.flow.classes.map((c) => c.id)).toEqual(['a', 'c']);
  expect(d.flow.links).toEqual([]);
  expect(onClose).toHaveBeenCalled();
});

test('changing the fact field recomputes the id and updates links', () => {
  const { edit } = setup('a');
  fireEvent.change(screen.getByLabelText('Fact field of Users'), { target: { value: 'ltv' } });
  const d = last(edit);
  const id = 'users:ltv:SUM';
  expect(d.flow.classes[0]!.metrics[0]!.id).toBe(id);
  expect(d.flow.links[0]!.from.metricId).toBe(id);
});

test('a stage change that would turn a link backward says why and changes nothing', () => {
  const { edit } = setup('a');
  fireEvent.change(screen.getByLabelText('Stage'), { target: { value: 's3' } });
  expect(edit).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('This move would turn a link backward');
});

test('Move down swaps with the next class in the column', () => {
  const { edit } = setup('b');
  fireEvent.click(screen.getByRole('button', { name: 'Move down' }));
  const cs = last(edit).flow.classes;
  expect(cs.find((c) => c.id === 'b')!.order).toBe(1);
  expect(cs.find((c) => c.id === 'c')!.order).toBe(0);
});

test('changing the entity Data Mart asks first when metrics would be dropped', () => {
  const f = flow();
  f.classes[0]!.metrics.push(metric('orders', 'amount', 'Joined', { id: 'orders:amount:SUM', fact: { ...fact('orders', 'amount'), measure: { field: 'amount', fn: 'SUM' } } }));
  const { edit } = setup('a', {}, f);
  fireEvent.change(screen.getByLabelText('Entity Data Mart'), { target: { value: 'leads' } });
  expect(edit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Change and remove' }));
  const a = last(edit).flow.classes.find((c) => c.id === 'a')!;
  expect(a.entityMartId).toBe('leads');
  expect(a.metrics).toEqual([]);
});

test('read-only shows values as text', () => {
  setup('a', { readOnly: true });
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Remove class' })).toBeNull();
  expect(screen.getByText('Visit → buyer', { exact: false })).toBeInTheDocument();
  expect(screen.getAllByText('Visitors').length).toBeGreaterThan(0);
});

test("the star metric shows the goal's alias, date and plan, and an edit never writes them back into the flow", () => {
  const goal = { ...fact('users', 'user_id', 'signup'), alias: 'Goal name', plan: null };
  const { edit } = setup('a', { goal }, flow(), UID);
  expect(screen.getByText('Goal name')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('On the card: Goal name'));
  const m = last(edit).flow.classes[0]!.metrics[0]!;
  expect(m.name).toBe('Users');
  expect(m.fact.dateField).toBe('created_at');
  expect(m.onCard).toBe(!flow().classes[0]!.metrics[0]!.onCard);
});
