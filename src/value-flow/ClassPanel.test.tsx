import { fireEvent, render, screen, within } from '../test-host';
import { useState } from 'react';
import { vi } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ValueFlowState } from '../setup/useSetup';
import { Sheet } from '../ui/Sheet';
import { ClassPanel } from './ClassPanel';
import type { FlowClass, FlowMetric, FlowSettings } from './types';
import type { FlowDraft } from './writeBack';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('created_at', 'DATE'), fxField('channel', 'STRING')], [{ aliasPath: 'orders', dataMartId: 'orders' }], 'user_id');
const orders = fxMart('orders', [pk('order_id'), fxField('amount', 'NUMERIC'), fxField('date', 'DATE')], [], 'order_id');
const deals = fxMart('deals', [pk('deal_id'), fxField('date', 'DATE')], [], 'deal_id');
const leads = fxMart('leads', [pk('lead_id'), fxField('date', 'DATE')], [], 'lead_id');
const graph = fxGraph([users, orders, deals, leads]);

const fact = (martId: string, field: string, dateField = 'date') => ({ martId, measure: { field, fn: 'COUNT_DISTINCT' as const }, dateField, kind: 'flow' as const, alias: field });
const metric = (martId: string, field: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:COUNT_DISTINCT`, name, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: false, recommended: false, ...over });
const cls = (id: string, name: string, mart: string, order: number, metrics: FlowMetric[]): FlowClass => ({ id, name, entityMartId: mart, order, metrics, dimensions: [] });
const UID = 'users:user_id:COUNT_DISTINCT';
const OID = 'orders:order_id:COUNT_DISTINCT';
const DID = 'deals:deal_id:COUNT_DISTINCT';
/** Makes Deals the Company level critical class. */
const dealsGoal = { ...fact('deals', 'deal_id'), plan: null };

/** Visitors leads to Buyers, which leads to Deals; with `dealsGoal` Deals is the critical class. */
const flow = (): FlowSettings => ({
  classes: [
    cls('a', 'Visitors', 'users', 0, [metric('users', 'user_id', 'Users', { fact: fact('users', 'user_id', 'created_at') })]),
    cls('b', 'Buyers', 'orders', 0, [metric('orders', 'order_id', 'Orders')]),
    cls('c', 'Deals', 'deals', 0, [metric('deals', 'deal_id', 'Deals created')]),
  ],
  links: [
    { id: 'l1', from: { classId: 'a', metricId: UID }, to: { classId: 'b', metricId: OID }, name: 'Visit → buyer' },
    { id: 'l2', from: { classId: 'b', metricId: null }, to: { classId: 'c', metricId: null }, name: '' },
  ],
});
const noLinks = (): FlowSettings => ({ ...flow(), links: [] });

const setup = (classId: string, over: Partial<ValueFlowState> = {}, f: FlowSettings = flow(), target: string | null = null, inSheet = false) => {
  const edit = vi.fn<(d: FlowDraft) => void>();
  const onClose = vi.fn();
  const setTarget = vi.fn<(id: string) => void>();
  const onOpenSetup = vi.fn();
  const state: ValueFlowState = { draft: { flow: f }, target, goal: null, saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit, setTarget, open: vi.fn(), notice: null, ...over };
  const panel = <ClassPanel state={state} classId={classId} onClose={onClose} onOpenSetup={onOpenSetup} />;
  render(inSheet ? <Sheet title="Sheet" description="Class of the value tree" onClose={onClose}>{panel}</Sheet> : panel);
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
  const { edit, setTarget } = setup('a', {}, { ...f, links: [] });
  expect(screen.getByRole('button', { name: 'Target metric: Joined' })).toBeDisabled();
  expect(screen.getByText('Shows on the main canvas once the flow view ships')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Target metric: Users' }));
  expect(setTarget).toHaveBeenCalledWith(UID);
  expect(edit).not.toHaveBeenCalled();
});

test('clicking the star on another metric calls setTarget', () => {
  const f = flow();
  f.classes[0]!.metrics.push(metric('users', 'ltv', 'LTV', { id: 'users:ltv:SUM', fact: { ...fact('users', 'ltv', 'created_at'), measure: { field: 'ltv', fn: 'SUM' } } }));
  const { setTarget } = setup('a', {}, { ...f, links: [] }, UID);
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

test('Leads to lists only classes that make no loop and stages the pick', () => {
  const { edit } = setup('a', { goal: dealsGoal }, noLinks(), DID);
  expect(opts(screen.getByLabelText('Leads to'))).toEqual(['', 'b', 'c']);
  expect(screen.getByRole('option', { name: 'Nothing (not in the tree)' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Leads to'), { target: { value: 'b' } });
  const links = last(edit).flow.links.filter((l) => l.from.classId === 'a');
  expect(links).toHaveLength(1);
  expect(links[0]!.to.classId).toBe('b');
  expect(links[0]!.from.metricId).toBeNull();
});

test('a class that leads further on cannot lead back to its own causes', () => {
  setup('b', { goal: dealsGoal }, flow(), DID);
  expect(opts(screen.getByLabelText('Leads to'))).toEqual(['', 'c']);
  expect(screen.getByLabelText('Leads to')).toHaveValue('c');
});

test('picking Nothing removes the link', () => {
  const { edit } = setup('a', { goal: dealsGoal }, flow(), DID);
  fireEvent.change(screen.getByLabelText('Leads to'), { target: { value: '' } });
  expect(last(edit).flow.links.some((l) => l.from.classId === 'a')).toBe(false);
});

test('the link metrics offer Pick the metrics and store null for it, and the link name edits', () => {
  const { edit } = setup('a', { goal: dealsGoal }, flow(), DID);
  expect(opts(screen.getByLabelText('From metric to Buyers'))).toEqual(['', UID]);
  expect(screen.getAllByRole('option', { name: 'Pick the metrics' })).toHaveLength(2);
  fireEvent.change(screen.getByLabelText('From metric to Buyers'), { target: { value: '' } });
  expect(last(edit).flow.links[0]!.from.metricId).toBeNull();
  fireEvent.change(screen.getByLabelText('To metric of Buyers'), { target: { value: '' } });
  expect(last(edit).flow.links[0]!.to.metricId).toBeNull();
  fireEvent.change(screen.getByLabelText('Name of link to Buyers'), { target: { value: 'Buys' } });
  expect(last(edit).flow.links[0]!.name).toBe('Buys');
  expect(screen.queryByRole('button', { name: '+ Add link' })).toBeNull();
});

test('the critical class shows "Holds the target metric" and no Leads to select', () => {
  setup('c', { goal: dealsGoal }, flow(), DID);
  expect(screen.getByText('Holds the target metric')).toBeInTheDocument();
  expect(screen.queryByLabelText('Leads to')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
});

test('a star on a class that leads somewhere asks first, then removes its link and sets the target', () => {
  const { edit, setTarget } = setup('a', { goal: dealsGoal }, flow(), DID);
  fireEvent.click(screen.getByRole('button', { name: 'Target metric: Users' }));
  expect(edit).not.toHaveBeenCalled();
  expect(setTarget).not.toHaveBeenCalled();
  const dialog = screen.getByRole('alertdialog');
  expect(within(dialog).getByText('Make Visitors the Company level critical class?')).toBeInTheDocument();
  expect(within(dialog).getByText('It will stop leading to Buyers.')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Make critical' }));
  expect(last(edit).flow.links.map((l) => l.id)).toEqual(['l2']);
  expect(setTarget).toHaveBeenCalledWith(UID);
});

test('Recommended and Recommended dimensions stage on the class', () => {
  const { edit } = setup('a', {}, noLinks());
  fireEvent.click(screen.getByLabelText('Recommended: Users'));
  expect(last(edit).flow.classes[0]!.metrics[0]!.recommended).toBe(true);
  fireEvent.click(screen.getByRole('combobox', { name: 'Recommended dimensions' }));
  fireEvent.click(screen.getByRole('option', { name: /channel/ }));
  expect(last(edit).flow.classes[0]!.dimensions).toEqual(['channel']);
  expect(screen.getAllByText('Shown first in the Flow view. Leave empty to show all.')).toHaveLength(2);
});

test('a member sees Leads to and the dimensions as text', () => {
  const f = flow();
  f.classes[0]!.dimensions = ['channel'];
  setup('a', { readOnly: true, goal: dealsGoal }, f, DID);
  expect(screen.getByText('Buyers')).toBeInTheDocument();
  expect(screen.getByText('channel')).toBeInTheDocument();
  expect(screen.queryByLabelText('Leads to')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
});

test('without recommended dimensions a member sees All dimensions', () => {
  setup('a', { readOnly: true }, flow());
  expect(screen.getByText('All dimensions')).toBeInTheDocument();
});

test('Remove class removes its links after confirming, and says where the classes that lead to it go', () => {
  const { edit, onClose } = setup('b', { goal: dealsGoal }, flow(), DID);
  fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
  expect(edit).not.toHaveBeenCalled();
  const dialog = screen.getByRole('alertdialog');
  expect(within(dialog).getByText('The class and its links will be removed. The classes that lead to it move to "Not in the tree yet".')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove class' }));
  const d = last(edit);
  expect(d.flow.classes.map((c) => c.id)).toEqual(['a', 'c']);
  expect(d.flow.links).toEqual([]);
  expect(onClose).toHaveBeenCalled();
});

test('Remove class of a class nothing leads to keeps the short text', () => {
  setup('a', { goal: dealsGoal }, flow(), DID);
  fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
  expect(within(screen.getByRole('alertdialog')).getByText('The class and the links that touch it will be removed.')).toBeInTheDocument();
});

test('changing the fact field recomputes the id and updates links', () => {
  const { edit } = setup('a');
  fireEvent.change(screen.getByLabelText('Fact field of Users'), { target: { value: 'ltv' } });
  const d = last(edit);
  const id = 'users:ltv:SUM';
  expect(d.flow.classes[0]!.metrics[0]!.id).toBe(id);
  expect(d.flow.links[0]!.from.metricId).toBe(id);
});

test('removing a metric keeps the links that named it and clears their metric', () => {
  const { edit } = setup('a', {}, flow(), 'x:y:SUM');
  fireEvent.click(screen.getByRole('button', { name: 'Remove metric Users' }));
  const d = last(edit);
  expect(d.flow.classes[0]!.metrics).toEqual([]);
  expect(d.flow.links[0]).toMatchObject({ id: 'l1', from: { classId: 'a', metricId: null }, to: { classId: 'b', metricId: OID } });
});

describe('Move up and Move down', () => {
  const crowd = (): FlowSettings => ({
    classes: [cls('a', 'Visitors', 'users', 0, []), cls('d', 'Leads', 'leads', 1, []), cls('b', 'Buyers', 'orders', 0, [])],
    links: [
      { id: 'l1', from: { classId: 'a', metricId: null }, to: { classId: 'b', metricId: null }, name: '' },
      { id: 'l2', from: { classId: 'd', metricId: null }, to: { classId: 'b', metricId: null }, name: '' },
    ],
  });
  test('Move down swaps with the next class that leads to the same class', () => {
    const { edit } = setup('a', {}, crowd());
    expect(screen.getByRole('button', { name: 'Move up' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Move down' }));
    const cs = last(edit).flow.classes;
    expect(cs.find((c) => c.id === 'a')!.order).toBe(1);
    expect(cs.find((c) => c.id === 'd')!.order).toBe(0);
  });
  test('Move up swaps with the previous one', () => {
    const { edit } = setup('d', {}, crowd());
    fireEvent.click(screen.getByRole('button', { name: 'Move up' }));
    const cs = last(edit).flow.classes;
    expect(cs.find((c) => c.id === 'd')!.order).toBe(0);
    expect(cs.find((c) => c.id === 'a')!.order).toBe(1);
  });
  test('both are hidden when the class leads to nothing', () => {
    setup('b', {}, crowd());
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move down' })).toBeNull();
  });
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
  expect(screen.queryByRole('button', { name: 'Move down' })).toBeNull();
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

test('the panel has no header or Close of its own; the footer holds Done and the draft note', () => {
  const { onClose } = setup('a');
  expect(screen.queryByRole('heading', { name: 'Visitors' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  expect(screen.getByText('Changes are kept as a draft until you save Settings')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('a member gets Close and no draft note', () => {
  const { onClose } = setup('a', { readOnly: true });
  expect(screen.queryByText('Changes are kept as a draft until you save Settings')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('fields sit in cards: identity and links, metrics, recommended dimensions', () => {
  setup('a');
  const cards = [...document.querySelectorAll('.gy-sheet-body > .gy-vf-sec')];
  expect(cards).toHaveLength(3);
  expect(within(cards[0] as HTMLElement).getByLabelText('Class name')).toBeInTheDocument();
  expect(within(cards[0] as HTMLElement).getByLabelText('Leads to')).toBeInTheDocument();
  expect(within(cards[1] as HTMLElement).getByRole('heading', { name: 'Metrics' })).toBeInTheDocument();
  expect(within(cards[2] as HTMLElement).getByRole('heading', { name: 'Recommended dimensions' })).toBeInTheDocument();
});

describe('inside the sheet', () => {
  const withDims = () => { const f = flow(); f.classes[0]!.dimensions = []; return f; };

  test('the confirm dialog is reachable, takes Tab and Escape itself, and leaves the sheet open', () => {
    const { edit } = setup('b', { goal: dealsGoal }, flow(), DID, true);
    const remove = screen.getByRole('button', { name: 'Remove class' });
    remove.focus();
    fireEvent.click(remove);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.closest('[inert]')).toBeNull();
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    const confirm = within(dialog).getByRole('button', { name: 'Remove class' });
    expect(cancel).toHaveFocus();
    // the sheet's body and footer are behind the dialog
    expect(document.querySelector('.gy-sheet-body[inert]')).not.toBeNull();
    fireEvent.keyDown(cancel, { key: 'Tab' });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(confirm, { key: 'Tab' });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Sheet' })).toBeInTheDocument();
    expect(document.querySelector('.gy-sheet-body[inert]')).toBeNull();
    expect(remove).toHaveFocus();
    expect(edit).not.toHaveBeenCalled();
  });

  test('confirming in the dialog by pointer removes the class and closes the sheet', () => {
    const { edit, onClose } = setup('b', { goal: dealsGoal }, flow(), DID, true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    fireEvent.mouseDown(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    expect(last(edit).flow.classes.map((c) => c.id)).toEqual(['a', 'c']);
    expect(onClose).toHaveBeenCalled();
  });

  test('the dimensions list opens, picks by keyboard and pointer, and Escape closes only the list', () => {
    const { edit, onClose } = setup('a', {}, withDims(), null, true);
    const box = screen.getByRole('combobox', { name: 'Recommended dimensions' });
    box.focus();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox', { name: 'Recommended dimensions' });
    expect(list.closest('[inert]')).toBeNull();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(last(edit).flow.classes[0]!.dimensions).toEqual(['channel']);
    edit.mockClear();
    fireEvent.click(within(list).getByRole('option', { name: /channel/i }));
    expect(last(edit).flow.classes[0]!.dimensions).toEqual(['channel']);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Sheet' })).toBeInTheDocument();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
