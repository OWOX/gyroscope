import { cleanup, fireEvent, render, screen, within } from '../test-host';
import { useState } from 'react';
import { vi } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ValueFlowState } from '../setup/useSetup';
import { Sheet } from '../ui/Sheet';
import { ClassPanel } from './ClassPanel';
import { withGoalClass } from './newClass';
import { targetOf } from './writeBack';
import { EMPTY_SETUP } from '../store/settings';
import type { FlowClass, FlowMetric, FlowSettings } from './types';
import type { FlowDraft } from './writeBack';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('created_at', 'DATE'), fxField('channel', 'STRING')], [{ aliasPath: 'orders', dataMartId: 'orders' }], 'user_id');
const orders = fxMart('orders', [pk('order_id'), fxField('amount', 'NUMERIC'), fxField('tax', 'NUMERIC'), fxField('date', 'DATE'), fxField('shipped_at', 'DATE')], [], 'order_id');
const deals = fxMart('deals', [pk('deal_id'), fxField('date', 'DATE')], [], 'deal_id');
const leads = fxMart('leads', [pk('lead_id'), fxField('date', 'DATE')], [], 'lead_id');
const graph = fxGraph([users, orders, deals, leads]);

const fact = (martId: string, field: string, dateField = 'date') => ({ martId, measure: { field, fn: 'COUNT_DISTINCT' as const }, dateField, kind: 'flow' as const, alias: field });
const metric = (martId: string, field: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:COUNT_DISTINCT`, name, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: false, recommended: false, ...over });
const cls = (id: string, name: string, mart: string, order: number, metrics: FlowMetric[]): FlowClass => ({ id, name, entityMartId: mart, order, metrics, dimensions: [] });
const UID = 'users:user_id:COUNT_DISTINCT';
const OID = 'orders:order_id:COUNT_DISTINCT';
const DID = 'deals:deal_id:COUNT_DISTINCT';
/** Makes Deals the goal Data Mart. */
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
/** Opens the searchable dropdown and returns the values of its options. */
const opts = (label: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  return within(screen.getByRole('listbox', { name: label })).getAllByRole('option').map((o) => o.getAttribute('data-value'));
};
/** Picks an option by its accessible name, the way a person does: open the dropdown, click the option. */
const choose = (label: string, option: string | RegExp) => {
  const box = screen.getByRole('combobox', { name: label });
  if (box.getAttribute('aria-expanded') !== 'true') fireEvent.click(box);
  fireEvent.click(within(screen.getByRole('listbox', { name: label })).getByRole('option', { name: option }));
};
const key = (martId: string, path: string) => JSON.stringify([martId, path]);

test('the class has no name field, it carries its Data Mart name', () => {
  setup('a');
  expect(screen.queryByLabelText('Class name')).not.toBeInTheDocument();
});

test('fact Data Mart options are the entity mart and its joined marts only', () => {
  setup('a');
  const marts = new Set(opts('Fact of Users').map((v) => JSON.parse(v!)[0]));
  expect([...marts]).toEqual(['users', 'orders']);
});

test('the fact is one dropdown of fields, each under its Data Mart', () => {
  setup('a');
  expect(screen.getByRole('combobox', { name: 'Fact of Users' })).toHaveValue('Users · user_id');
  fireEvent.click(screen.getByRole('combobox', { name: 'Fact of Users' }));
  expect(screen.getByRole('option', { name: 'Orders · amount' })).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Fact of Users' }), { target: { value: 'orders' } });
  expect(within(screen.getByRole('listbox')).getAllByRole('option').every((o) => o.getAttribute('aria-label')!.startsWith('Orders'))).toBe(true);
  expect(screen.queryByLabelText('Fact Data Mart of Users')).toBeNull();
  expect(screen.queryByLabelText('Fact field of Users')).toBeNull();
});

test('a metric has no star button, and a joined-mart metric says it shows on the main canvas later', () => {
  const f = flow();
  f.classes[0]!.metrics.push(metric('orders', 'amount', 'Joined', { id: 'orders:amount:SUM', fact: { ...fact('orders', 'amount'), measure: { field: 'amount', fn: 'SUM' } } }));
  const { edit } = setup('a', {}, { ...f, links: [] }, UID);
  expect(screen.queryByRole('button', { name: /Target metric/ })).toBeNull();
  expect(screen.queryByText('★')).toBeNull();
  expect(screen.queryByText('★ Target')).toBeNull();
  expect(screen.getByText('Shows on the main canvas once the funnel view ships')).toBeInTheDocument();
  expect(edit).not.toHaveBeenCalled();
});

test("the star metric's plan and fact are read-only with Set in Setup, Goal", () => {
  const { onOpenSetup } = setup('a', {}, flow(), UID);
  for (const l of ['Fact of Users', 'Aggregation of Users', 'Fact date field of Users', 'Plan of Users']) expect(screen.queryByLabelText(l)).toBeNull();
  expect(screen.queryByLabelText('Name of Users')).toBeNull();
  // format and On the card stay editable
  expect(screen.getByRole('combobox', { name: 'Format of Users' })).toBeEnabled();
  expect(screen.getByLabelText('On the card: Users')).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Set in Setup, Goal' }));
  expect(onOpenSetup).toHaveBeenCalledTimes(1);
});

test('a metric that is not the star keeps editable fact fields and has no Set in Setup line', () => {
  setup('a', {}, flow(), 'x:y:SUM');
  expect(screen.getByRole('combobox', { name: 'Fact of Users' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Set in Setup, Goal' })).toBeNull();
});

describe('the goal class refuses edits that would move it', () => {
  const GOAL = 'This is the goal. Change the critical number in Setup.';
  const refused = (edit: ReturnType<typeof setup>['edit']) => { expect(edit).not.toHaveBeenCalled(); expect(screen.getByRole('status')).toHaveTextContent(GOAL); };
  test('entity Data Mart changed', () => {
    const { edit } = setup('c', { goal: dealsGoal }, flow(), DID);
    choose('Entity Data Mart', 'Leads');
    refused(edit);
  });
  test('class removed, with no dialog', () => {
    const { edit } = setup('c', { goal: dealsGoal }, flow(), DID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    refused(edit);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  test('the goal metric cannot be removed', () => {
    const { edit } = setup('c', { goal: dealsGoal }, flow(), DID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove metric deal_id' }));
    refused(edit);
  });
  test('a class that holds no goal metric is still the goal when it sits on the goal Data Mart', () => {
    const f = flow();
    f.classes[2]!.metrics = [];
    const { edit } = setup('c', { goal: dealsGoal }, f, null);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    refused(edit);
  });
  test('another class removes as before', () => {
    setup('a', { goal: dealsGoal }, flow(), DID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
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
  const sel = screen.getByRole('combobox', { name: 'Aggregation of Users' });
  sel.focus();
  choose('Aggregation of Users', 'Count distinct');
  expect(screen.getByRole('combobox', { name: 'Aggregation of Users' })).toBe(sel);
  expect(sel).toHaveValue('Count distinct');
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
  expect(opts('Leads to')).toEqual(['', 'b', 'c']);
  expect(screen.getByRole('option', { name: 'Nothing (not in the tree)' })).toBeInTheDocument();
  choose('Leads to', 'Buyers');
  const links = last(edit).flow.links.filter((l) => l.from.classId === 'a');
  expect(links).toHaveLength(1);
  expect(links[0]!.to.classId).toBe('b');
  expect(links[0]!.from.metricId).toBeNull();
});

test('a class that leads further on cannot lead back to its own causes', () => {
  setup('b', { goal: dealsGoal }, flow(), DID);
  expect(screen.getByRole('combobox', { name: 'Leads to' })).toHaveAttribute('data-value', 'c');
  expect(screen.getByRole('combobox', { name: 'Leads to' })).toHaveValue('Deals');
  expect(opts('Leads to')).toEqual(['', 'c']);
});

test('picking Nothing removes the link', () => {
  const { edit } = setup('a', { goal: dealsGoal }, flow(), DID);
  choose('Leads to', 'Nothing (not in the tree)');
  expect(last(edit).flow.links.some((l) => l.from.classId === 'a')).toBe(false);
});

test('the link metrics offer Pick the metrics and store null for it, and the link name edits', () => {
  const { edit } = setup('a', { goal: dealsGoal }, flow(), DID);
  expect(opts('From metric to Buyers')).toEqual(['', UID]);
  // each metric sits under the Data Mart of its fact
  expect(screen.getByRole('option', { name: 'Users · Users' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Pick the metrics' })).toBeInTheDocument();
  choose('From metric to Buyers', 'Pick the metrics');
  expect(last(edit).flow.links[0]!.from.metricId).toBeNull();
  expect(opts('To metric of Buyers')).toEqual(['', OID]);
  expect(screen.getByRole('option', { name: 'Orders · Orders' })).toBeInTheDocument();
  choose('To metric of Buyers', 'Pick the metrics');
  expect(last(edit).flow.links[0]!.to.metricId).toBeNull();
  fireEvent.change(screen.getByLabelText('Name of link to Buyers'), { target: { value: 'Buys' } });
  expect(last(edit).flow.links[0]!.name).toBe('Buys');
  expect(screen.queryByRole('button', { name: '+ Add link' })).toBeNull();
});

test('the goal class has no Leads to select and says it is the goal', () => {
  setup('c', { goal: dealsGoal }, flow(), DID);
  expect(screen.getByText('Nothing, it is the goal')).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Leads to' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
});

test('no sheet has a star mark or a make-critical dialog', () => {
  setup('c', { goal: dealsGoal }, flow(), DID);
  expect(screen.queryByTitle('Target metric')).toBeNull();
  expect(screen.queryByText('★')).toBeNull();
  expect(screen.getByRole('button', { name: 'Set in Setup, Goal' })).toBeInTheDocument();
});

test('Recommended and Recommended dimensions stage on the class', () => {
  const { edit } = setup('a', {}, noLinks());
  fireEvent.click(screen.getByLabelText('Recommended: Users'));
  expect(last(edit).flow.classes[0]!.metrics[0]!.recommended).toBe(true);
  fireEvent.click(screen.getByRole('combobox', { name: 'Recommended dimensions' }));
  fireEvent.click(screen.getByRole('option', { name: 'Users · channel' }));
  expect(last(edit).flow.classes[0]!.dimensions).toEqual(['channel']);
  expect(screen.getAllByText('Shown first when Funnel is on, on the main canvas. Leave empty to show all.')).toHaveLength(2);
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
  expect(within(dialog).getByText('The class and its links will be removed. The classes that lead to it move to the row below the canvas.')).toBeInTheDocument();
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
  choose('Fact of Users', 'Users · ltv');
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
  choose('Entity Data Mart', 'Leads');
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
  expect(screen.getByText('Entity Data Mart').parentElement).toHaveTextContent('Users');
  expect(screen.queryByRole('button', { name: 'Remove class' })).toBeNull();
  expect(screen.getByText('Visit → buyer', { exact: false })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Move down' })).toBeNull();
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
  expect(within(cards[0] as HTMLElement).getByRole('combobox', { name: 'Entity Data Mart' })).toBeInTheDocument();
  expect(within(cards[0] as HTMLElement).getByRole('combobox', { name: 'Leads to' })).toBeInTheDocument();
  expect(within(cards[1] as HTMLElement).getByRole('heading', { name: 'Metrics' })).toBeInTheDocument();
  expect(within(cards[2] as HTMLElement).getByRole('heading', { name: 'Recommended dimensions' })).toBeInTheDocument();
});

/** The panel on a draft that keeps its edits, so a dropdown that appears after a pick can be driven. */
const live = (classId: string, f: FlowSettings, extra: Partial<ValueFlowState> = {}) => {
  const seen: { draft: FlowDraft } = { draft: { flow: f } };
  const Host = () => {
    const [d, setD] = useState<FlowDraft>({ flow: f });
    seen.draft = d;
    const state: ValueFlowState = { draft: d, target: null, goal: null, setTarget: vi.fn(), saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit: setD, open: vi.fn(), notice: null, ...extra };
    return <ClassPanel state={state} classId={classId} onClose={vi.fn()} />;
  };
  render(<Host />);
  return seen;
};
const metricOf = (seen: { draft: FlowDraft }) => seen.draft.flow.classes[0]!.metrics[0]!;

describe('dropdowns that pick a Data Mart and a field together', () => {
  test('a field of another Data Mart resets the date field to that mart, one of the same mart keeps it', () => {
    const seen = live('a', noLinks());
    expect(metricOf(seen).fact.dateField).toBe('created_at');
    choose('Fact of Users', 'Users · ltv');
    expect(metricOf(seen).fact).toMatchObject({ martId: 'users', dateField: 'created_at', measure: { field: 'ltv' } });
    choose('Fact of Users', 'Orders · amount');
    expect(metricOf(seen).fact).toMatchObject({ martId: 'orders', dateField: 'date', measure: { field: 'amount' } });
    expect(screen.getByRole('combobox', { name: 'Fact of Users' })).toHaveValue('Orders · amount');
  });

  test('the plan lists Not set first, then every series field under its Data Mart, and gets its own date field', () => {
    const seen = live('a', noLinks());
    expect(screen.queryByRole('combobox', { name: 'Plan date field of Users' })).toBeNull();
    const values = opts('Plan of Users');
    expect(values[0]).toBe('');
    expect(screen.getByRole('option', { name: 'Not set' })).toBeInTheDocument();
    expect(new Set(values.slice(1).map((v) => JSON.parse(v!)[0]))).toEqual(new Set(['users', 'orders']));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Plan of Users' }), { key: 'Escape' });
    choose('Plan of Users', 'Users · ltv');
    expect(metricOf(seen).plan).toMatchObject({ martId: 'users', dateField: 'created_at', shape: 'daily', measure: { field: 'ltv' } });
    expect(screen.getByRole('combobox', { name: 'Plan date field of Users' })).toBeInTheDocument();
    choose('Plan of Users', 'Orders · amount');
    expect(metricOf(seen).plan).toMatchObject({ martId: 'orders', dateField: 'date' });
    choose('Plan of Users', 'Not set');
    expect(metricOf(seen).plan).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Plan date field of Users' })).toBeNull();
  });

  test('a plan field of the same Data Mart keeps its date field', () => {
    const seen = live('a', noLinks());
    choose('Plan of Users', 'Orders · amount');
    choose('Plan date field of Users', 'shipped_at');
    choose('Plan of Users', 'Orders · tax');
    expect(metricOf(seen).plan).toMatchObject({ martId: 'orders', measure: { field: 'tax' }, dateField: 'shipped_at' });
    choose('Plan of Users', 'Users · ltv');
    expect(metricOf(seen).plan).toMatchObject({ martId: 'users', dateField: 'created_at' });
  });

  test('the forecast field is one dropdown without Not set and has its own date field', () => {
    const seen = live('a', noLinks());
    choose('Forecast of Users', 'A Data Mart field');
    expect(metricOf(seen).forecast).toMatchObject({ kind: 'mart' });
    expect(opts('Forecast field of Users')).not.toContain('');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Forecast field of Users' }), { key: 'Escape' });
    choose('Forecast field of Users', 'Orders · amount');
    expect(metricOf(seen).forecast).toMatchObject({ kind: 'mart', def: { martId: 'orders', dateField: 'date' } });
    expect(screen.getByRole('combobox', { name: 'Forecast date field of Users' })).toBeInTheDocument();
  });

  test('a field that is no longer in the list stays visible and selected', () => {
    const f = noLinks();
    f.classes[0]!.metrics[0]!.fact = { ...fact('users', 'old_field', 'created_at'), measure: { field: 'old_field', fn: 'SUM' } };
    live('a', f);
    expect(screen.getByRole('combobox', { name: 'Fact of Users' })).toHaveValue('Users · old_field');
  });

  test('every dropdown is searchable with its own placeholder', () => {
    setup('a');
    const ph = (label: string) => { fireEvent.click(screen.getByRole('combobox', { name: label })); return screen.getByRole('combobox', { name: label }).getAttribute('placeholder'); };
    expect(ph('Entity Data Mart')).toBe('Search Data Marts');
    expect(ph('Leads to')).toBe('Search classes');
    expect(ph('Fact of Users')).toBe('Search fields');
    expect(ph('Plan of Users')).toBe('Search fields');
    expect(ph('Fact date field of Users')).toBe('Search fields');
    expect(ph('Aggregation of Users')).toBe('Search');
    expect(ph('Format of Users')).toBe('Search');
    expect(document.querySelector('.gy-sheet-body select, form select, select')).toBeNull();
  });

  test('the dimensions search and the series date fields are field lists', () => {
    live('a', noLinks());
    choose('Plan of Users', 'Users · ltv');
    fireEvent.click(screen.getByRole('combobox', { name: 'Plan date field of Users' }));
    expect(screen.getByRole('combobox', { name: 'Plan date field of Users' })).toHaveAttribute('placeholder', 'Search fields');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Plan date field of Users' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('combobox', { name: 'Recommended dimensions' }));
    expect(screen.getByRole('combobox', { name: 'Recommended dimensions' })).toHaveAttribute('placeholder', 'Search fields');
  });

  test('clicking the visible label focuses its control', () => {
    setup('a');
    fireEvent.click(screen.getByText('Fact of Users'));
    expect(screen.getByRole('combobox', { name: 'Fact of Users' })).toHaveFocus();
    fireEvent.click(screen.getByText('Entity Data Mart'));
    expect(screen.getByRole('combobox', { name: 'Entity Data Mart' })).toHaveFocus();
  });

  test('typing a Data Mart name finds its fields', () => {
    live('a', noLinks());
    fireEvent.click(screen.getByRole('combobox', { name: 'Fact of Users' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Fact of Users' }), { target: { value: 'orders' } });
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('option').every((o) => o.getAttribute('aria-label')!.startsWith('Orders'))).toBe(true);
  });
});

describe('inside the sheet', () => {
  const pickBy = (label: string) => screen.getByRole('combobox', { name: label });

  test('a dropdown opens above the sheet, picks by keyboard, and Escape closes only the list', () => {
    const { edit, onClose } = setup('a', { goal: dealsGoal }, noLinks(), DID, true);
    const box = pickBy('Leads to');
    box.focus();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox', { name: 'Leads to' });
    expect(list.closest('[inert]')).toBeNull();
    expect(list.closest('.gy-sheet')).not.toBeNull();
    fireEvent.change(box, { target: { value: 'buy' } });
    expect(within(list).getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(last(edit).flow.links.find((l) => l.from.classId === 'a')!.to.classId).toBe('b');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Sheet' })).toBeInTheDocument();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('a dropdown picks by pointer, and a click on an option does not close the sheet', () => {
    const { edit, onClose } = setup('a', { goal: dealsGoal }, noLinks(), DID, true);
    fireEvent.click(pickBy('Leads to'));
    const option = within(screen.getByRole('listbox', { name: 'Leads to' })).getByRole('option', { name: 'Deals' });
    // the list keeps the combobox focused, so the mousedown must not be let through
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(last(edit).flow.links.find((l) => l.from.classId === 'a')!.to.classId).toBe('c');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('Tab leaves an open dropdown and moves through the sheet without losing the trap', () => {
    setup('a', { goal: dealsGoal }, noLinks(), DID, true);
    const box = pickBy('Entity Data Mart');
    box.focus();
    fireEvent.click(box);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.blur(box);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Sheet' })).toBeInTheDocument();
  });

  test('the search input of the dimensions takes typing and Space without toggling, and Escape closes only the list', () => {
    const { edit, onClose } = setup('a', {}, withDims(), null, true);
    const box = screen.getByRole('combobox', { name: 'Recommended dimensions' });
    box.focus();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.change(box, { target: { value: 'chan' } });
    fireEvent.keyDown(box, { key: ' ' });
    expect(edit).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(last(edit).flow.classes[0]!.dimensions).toEqual(['channel']);
    expect(fireEvent.keyDown(box, { key: 'Escape' })).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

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

describe('the unique count of a class', () => {
  const monthly = fxMart('monthly', [pk('month'), pk('customer_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE'), fxField('shipped_at', 'DATE')], [], ['month', 'customer_id']);
  const two = fxGraph([monthly, users]);
  const mf = (id: string, field: string): FlowMetric => metric('monthly', field, 'Rows', { id, onCard: true });
  const f = (m: FlowMetric): FlowSettings => ({ classes: [cls('m', 'Monthly', 'monthly', 0, [m])], links: [] });

  test('on a composite key shows read-only text instead of the fact and aggregation dropdowns', () => {
    setup('m', { graph: two }, f(mf('monthly:month:COUNT_DISTINCT', 'month')));
    expect(screen.getByText('Unique count by month + customer_id')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Fact of Rows' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Aggregation of Rows' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Fact date field of Rows' })).toBeInTheDocument();
  });

  test('renaming it, changing its date field or format keeps its id, and it can be removed', () => {
    const id = 'monthly:month:COUNT_DISTINCT';
    const { edit } = setup('m', { graph: two }, f(mf(id, 'month')));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name of Rows' }), { target: { value: 'Months of customers' } });
    expect(last(edit).flow.classes[0]!.metrics[0]).toMatchObject({ id, name: 'Months of customers', fact: { measure: { field: 'month', fn: 'COUNT_DISTINCT' } } });
    choose('Fact date field of Rows', /shipped_at/);
    expect(last(edit).flow.classes[0]!.metrics[0]).toMatchObject({ id, fact: { dateField: 'shipped_at', measure: { field: 'month', fn: 'COUNT_DISTINCT' } } });
    choose('Format of Rows', 'Percent');
    expect(last(edit).flow.classes[0]!.metrics[0]).toMatchObject({ id, format: 'percent' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove metric Rows' }));
    expect(last(edit).flow.classes[0]!.metrics).toEqual([]);
  });

  test('without OWOX\'s key list, a count of the first key field of a composite key is read-only text too', () => {
    const lost = fxGraph([fxMart('monthly', [pk('month'), pk('customer_id'), fxField('date', 'DATE')], [], []), users]);
    setup('m', { graph: lost }, f(mf('monthly:month:COUNT_DISTINCT', 'month')));
    expect(screen.getByText('Unique count by month + customer_id')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Aggregation of Rows' })).toBeNull();
    cleanup();
    setup('m', { graph: lost }, f(mf('monthly:customer_id:COUNT_DISTINCT', 'customer_id')));
    expect(screen.queryByText(/^Unique count by/)).toBeNull();
  });

  test('on a single key keeps the fact and aggregation controls', () => {
    setup('a', { graph: two });
    expect(screen.queryByText(/^Unique count by/)).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Fact of Users' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Aggregation of Users' })).toBeInTheDocument();
  });

  test('a metric that counts one field of a composite key by hand keeps its controls', () => {
    setup('m', { graph: two }, f(mf('monthly:customer_id:COUNT_DISTINCT', 'customer_id')));
    expect(screen.queryByText(/^Unique count by/)).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Aggregation of Rows' })).toBeInTheDocument();
  });
});

test('the sheet of a goal class added at load shows the goal metric read-only with Set in Setup, Goal', () => {
  const goal = { ...fact('deals', 'deal_id'), alias: 'Deals won', plan: null };
  const loaded = withGoalClass({ classes: [cls('a', 'Visitors', 'users', 0, [])], links: [] }, { ...EMPTY_SETUP, goal }, graph);
  const added = loaded.classes.find((c) => c.entityMartId === 'deals')!;
  const { onOpenSetup } = setup(added.id, { goal }, loaded, targetOf(loaded, goal));
  expect(screen.getByText('Deals won')).toBeInTheDocument();
  for (const l of ['Fact of Deals won', 'Aggregation of Deals won', 'Fact date field of Deals won', 'Plan of Deals won']) expect(screen.queryByLabelText(l)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Set in Setup, Goal' }));
  expect(onOpenSetup).toHaveBeenCalledTimes(1);
});
