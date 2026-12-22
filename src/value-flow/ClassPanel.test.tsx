import { cleanup, fireEvent, render, screen, within } from '../test-host';
import { flowWarnings } from './rules';
import { useState } from 'react';
import { vi } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ValueFlowState } from '../setup/useSetup';
import { Sheet } from '../ui/Sheet';
import { ClassPanel } from './ClassPanel';
import { withGoalClass } from './newClass';
import { applyFlow, targetOf } from './writeBack';
import { EMPTY_SETUP } from '../store/settings';
import type { PlanDef, ProjectSettingsV5 } from '../types';
import type { FlowClass, FlowMetric, FlowSettings } from './types';
import type { FlowDraft } from './writeBack';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('spend', 'NUMERIC'), fxField('created_at', 'DATE'), fxField('channel', 'STRING')], [{ aliasPath: 'orders', dataMartId: 'orders' }, { aliasPath: 'orders.refunds', dataMartId: 'refunds' }], 'user_id');
const orders = fxMart('orders', [pk('order_id'), fxField('amount', 'NUMERIC'), fxField('tax', 'NUMERIC'), fxField('date', 'DATE'), fxField('shipped_at', 'DATE')], [{ aliasPath: 'refunds', dataMartId: 'refunds' }], 'order_id');
const refunds = fxMart('refunds', [pk('refund_id'), fxField('refunded', 'NUMERIC'), fxField('date', 'DATE')], [], 'refund_id');
const deals = fxMart('deals', [pk('deal_id'), fxField('amount', 'NUMERIC'), fxField('date', 'DATE')], [], 'deal_id');
const leads = fxMart('leads', [pk('lead_id'), fxField('date', 'DATE')], [], 'lead_id');
const graph = fxGraph([users, orders, refunds, deals, leads]);

const fact = (martId: string, field: string, dateField = 'date') => ({ martId, measure: { field, fn: 'COUNT_DISTINCT' as const }, dateField, kind: 'flow' as const, alias: field });
const metric = (martId: string, field: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:COUNT_DISTINCT`, name, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: false, recommended: false, ...over });
/** A saved metric that sums a field. */
const sum = (martId: string, field: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => metric(martId, field, name, { id: `${martId}:${field}:SUM`, fact: { ...fact(martId, field), measure: { field, fn: 'SUM' } }, ...over });
const cls = (id: string, name: string, mart: string, order: number, metrics: FlowMetric[]): FlowClass => ({ id, name, entityMartId: mart, order, metrics, dimensions: [] });
const UID = 'users:user_id:COUNT_DISTINCT';
const OID = 'orders:order_id:COUNT_DISTINCT';
const DID = 'deals:deal_id:COUNT_DISTINCT';
/** Makes Deals the goal Data Mart. */
const dealsGoal = { ...fact('deals', 'deal_id'), plan: null };

/** Visitors leads to Buyers, which leads to Deals; with `dealsGoal` Deals is the critical class. Visitors keeps a legacy count of its users. */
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

const setup = (classId: string, over: Partial<ValueFlowState> = {}, f: FlowSettings = flow(), target: string | null = null, inSheet = false) => {
  const edit = vi.fn<(d: FlowDraft) => void>();
  const onClose = vi.fn();
  const state: ValueFlowState = { draft: { flow: f }, target, goal: null, saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit, setTarget: vi.fn(), open: vi.fn(), notice: null, ...over };
  const panel = <ClassPanel state={state} classId={classId} onClose={onClose} />;
  render(inSheet ? <Sheet title="Sheet" description="Class of the funnel" onClose={onClose}>{panel}</Sheet> : panel);
  return { edit, onClose };
};
const last = (edit: ReturnType<typeof setup>['edit']) => edit.mock.calls.at(-1)![0];
const rowNames = () => screen.getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'));
const box = (name: string) => screen.getByRole('checkbox', { name });
/** Picks an option of a plan dropdown the way a person does: open it, click the option. */
const choose = (label: string, option: string | RegExp) => {
  const c = screen.getByRole('combobox', { name: label });
  if (c.getAttribute('aria-expanded') !== 'true') fireEvent.click(c);
  fireEvent.click(within(screen.getByRole('listbox', { name: label })).getByRole('option', { name: option }));
};
const key = (martId: string, path: string) => JSON.stringify([martId, path]);
const planOf = (martId: string, field: string, dateField = 'date'): PlanDef => ({ martId, measure: { field, fn: 'SUM' }, dateField, shape: 'daily' });
const GOAL = 'This is the goal. Change the critical number in Setup.';

describe('the sheet holds one block, Metrics', () => {
  test('nothing else of the old sheet is there', () => {
    setup('a');
    expect(screen.getByRole('heading', { name: 'Metrics' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Date field', 'Metrics']);
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
    for (const label of ['Entity Data Mart', 'Leads to', 'Move up', 'Move down', 'Recommended dimensions', '+ Add metric', 'Link name', 'Aggregation of Users', 'Forecast of Users', 'Format of Users', 'Fact date field of Users']) {
      expect(screen.queryByText(label)).toBeNull();
      expect(screen.queryByLabelText(label)).toBeNull();
    }
    expect(screen.queryByText(/On the card/)).toBeNull();
    expect(screen.queryByText('Recommended')).toBeNull();
    expect(screen.queryByText('Visit → buyer')).toBeNull();
  });

  test('the footer holds Remove class and Done with the draft note', () => {
    const { onClose } = setup('a');
    expect(screen.getByText('Changes are kept as a draft until you save Settings')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove class' }).closest('.gy-sheet-footer')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the date field of the class', () => {
  const buyers = (metrics: FlowMetric[]): FlowSettings => ({ classes: [cls('b', 'Buyers', 'orders', 0, metrics)], links: [] });
  const dated = (m: FlowMetric, dateField: string | null): FlowMetric => ({ ...m, fact: { ...m.fact, dateField } });
  const field = () => screen.getByRole('combobox', { name: 'Date field of Buyers' });

  test('shows the date field the own-mart metrics share, above the metrics', () => {
    setup('b', {}, buyers([dated(sum('orders', 'amount', 'amount'), 'shipped_at'), dated(sum('orders', 'tax', 'tax'), 'shipped_at')]));
    expect(field()).toHaveValue('shipped_at');
    expect(field().compareDocumentPosition(screen.getByRole('heading', { name: 'Metrics' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('offers the date fields of the Data Mart and no Not set', () => {
    setup('b', {}, buyers([]));
    fireEvent.click(field());
    expect(within(screen.getByRole('listbox', { name: 'Date field of Buyers' })).getAllByRole('option').map((o) => o.getAttribute('data-value'))).toEqual(['date', 'shipped_at']);
  });

  test('never offers a date field of a joined Data Mart', () => {
    // Users joins Orders, which has date and shipped_at; only created_at is Users' own
    setup('a', {}, { classes: [cls('a', 'Visitors', 'users', 0, [])], links: [] });
    fireEvent.click(screen.getByRole('combobox', { name: 'Date field of Visitors' }));
    expect(within(screen.getByRole('listbox', { name: 'Date field of Visitors' })).getAllByRole('option').map((o) => o.getAttribute('data-value'))).toEqual(['created_at']);
  });

  test('a saved date value that is a joined field still shows as the current one', () => {
    setup('a', {}, { classes: [cls('a', 'Visitors', 'users', 0, [sum('users', 'ltv', 'ltv', { fact: { ...fact('users', 'ltv'), measure: { field: 'ltv', fn: 'SUM' }, dateField: 'orders.date' } })])], links: [] });
    expect(screen.getByRole('combobox', { name: 'Date field of Visitors' })).toHaveValue('orders.date');
  });

  test('with no such metric it shows the default a new metric would get', () => {
    setup('b', {}, buyers([]));
    expect(field()).toHaveValue('date');
  });

  test('differing fields show the placeholder, and opening writes nothing', () => {
    const { edit } = setup('b', {}, buyers([dated(sum('orders', 'amount', 'amount'), 'date'), dated(sum('orders', 'tax', 'tax'), 'shipped_at')]));
    expect(field()).toHaveValue('');
    expect(field()).toHaveAttribute('placeholder', 'Several date fields');
    fireEvent.click(field());
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(edit).not.toHaveBeenCalled();
  });

  test('a value that is gone shows as the current one', () => {
    setup('b', {}, buyers([dated(sum('orders', 'amount', 'amount'), 'removed_at')]));
    expect(field()).toHaveValue('removed_at');
  });

  test('a pick rewrites own-mart facts and own-mart plans and nothing else, the goal metric included', () => {
    const goalMetric = dated(metric('orders', 'order_id', 'Orders won'), 'date');
    const own = dated(sum('orders', 'amount', 'amount', { plan: planOf('orders', 'tax', 'date') }), 'date');
    const viaJoin = dated(sum('refunds', 'refunded', 'refunded', { plan: planOf('refunds', 'refunded', 'date') }), 'date');
    const other = dated(sum('orders', 'tax', 'tax', { plan: planOf('users', 'spend', 'created_at') }), 'date');
    const start = buyers([goalMetric, own, viaJoin, other]);
    const goal = { ...fact('orders', 'order_id'), alias: 'Orders won', plan: planOf('orders', 'amount', 'date') };
    const { edit } = setup('b', { goal }, start, goalMetric.id);
    fireEvent.click(field());
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Date field of Buyers' })).getByRole('option', { name: 'shipped_at' }));
    const next = last(edit).flow.classes[0]!.metrics;
    expect(next[0]).toEqual(goalMetric);
    expect(next[1]).toEqual({ ...own, fact: { ...own.fact, dateField: 'shipped_at' }, plan: { ...own.plan!, dateField: 'shipped_at' } });
    expect(next[2]).toEqual(viaJoin);
    expect(next[3]).toEqual({ ...other, fact: { ...other.fact, dateField: 'shipped_at' } });
    expect(last(edit).flow.links).toEqual(start.links);
  });

  test('a plan with a date field chosen on purpose keeps it, only a plan that followed its fact moves', () => {
    const follows = dated(sum('orders', 'amount', 'amount', { plan: planOf('orders', 'tax', 'date') }), 'date');
    const chosen = dated(sum('orders', 'tax', 'tax', { plan: planOf('orders', 'amount', 'planned_on') }), 'date');
    const { edit } = setup('b', {}, buyers([follows, chosen]));
    fireEvent.click(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'shipped_at' }));
    const next = last(edit).flow.classes[0]!.metrics;
    expect(next[0]!.plan!.dateField).toBe('shipped_at');
    expect(next[1]!.fact.dateField).toBe('shipped_at');
    expect(next[1]!.plan).toEqual(chosen.plan);
  });

  test('a plan of a metric on another Data Mart that reads this one is rewritten too', () => {
    const joined = dated(sum('refunds', 'refunded', 'refunded', { plan: planOf('orders', 'amount', 'date') }), 'date');
    const { edit } = setup('b', {}, buyers([joined]));
    fireEvent.click(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'shipped_at' }));
    expect(last(edit).flow.classes[0]!.metrics[0]).toEqual({ ...joined, plan: { ...joined.plan!, dateField: 'shipped_at' } });
  });

  test('with no metric to carry it, the pick is kept for the next check', () => {
    const { edit } = setup('b', {}, buyers([]));
    fireEvent.click(field());
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'shipped_at' }));
    expect(edit).not.toHaveBeenCalled();
    expect(field()).toHaveValue('shipped_at');
    fireEvent.click(box('amount'));
    expect(last(edit).flow.classes[0]!.metrics[0]!.fact.dateField).toBe('shipped_at');
  });

  test('a metric checked next to a shared date field takes it', () => {
    const { edit } = setup('b', {}, buyers([dated(sum('orders', 'tax', 'tax'), 'shipped_at')]));
    fireEvent.click(box('amount'));
    expect(last(edit).flow.classes[0]!.metrics.at(-1)!.fact.dateField).toBe('shipped_at');
  });

  test('a Data Mart with no date field says so and has no picker', () => {
    const bare = fxMart('bare', [pk('id'), fxField('n', 'NUMERIC')], [], 'id');
    setup('x', { graph: fxGraph([bare]) }, { classes: [cls('x', 'Bare', 'bare', 0, [])], links: [] });
    expect(screen.getByText('This Data Mart has no date field.')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Date field of Bare' })).toBeNull();
  });

  test('a member sees the value, disabled', () => {
    setup('b', { readOnly: true }, buyers([dated(sum('orders', 'amount', 'amount'), 'shipped_at')]));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Date field of Buyers' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Date field of Buyers' })).toHaveValue('shipped_at');
  });
});

describe('the list of fields OWOX can sum', () => {
  test('lists the summable fields of the entity Data Mart, one checkbox each, not keys, dates or text', () => {
    setup('a');
    // the Unique count row comes first, then ltv and spend in schema order
    expect(rowNames()).toEqual(['Unique count', 'ltv', 'spend']);
    expect(box('ltv')).not.toBeChecked();
  });

  test('leaves out fields OWOX cannot sum, disconnected and hidden ones, and lists nested leaves with their path', () => {
    const odd = fxMart('odd', [pk('id'), fxField('a_ok', 'NUMERIC'), fxField('b_no', 'NUMERIC', { allowedAggregations: ['AVG'] }), fxField('c_gone', 'NUMERIC', { status: 'DISCONNECTED' }), fxField('d_hidden', 'NUMERIC', { isHiddenForReporting: true }),
      fxField('e', 'RECORD', { fields: [fxField('inner', 'NUMERIC')] }), fxField('when', 'DATE')], [], 'id');
    setup('x', { graph: fxGraph([odd]) }, { classes: [cls('x', 'Odd', 'odd', 0, [])], links: [] });
    expect(rowNames()).toEqual(['Unique count', 'a_ok', 'inner']);
    expect(screen.getByText('e.inner')).toBeInTheDocument();
  });

  test('the empty state', () => {
    setup('l', {}, { classes: [cls('l', 'Leads', 'leads', 0, [])], links: [] });
    expect(screen.getByText('This Data Mart has no field OWOX can sum.')).toBeInTheDocument();
  });

  test('a saved metric that sums a field shows as that field row, checked', () => {
    const f = flow();
    f.classes[0]!.metrics.push(sum('users', 'ltv', 'Lifetime value'));
    setup('a', {}, f);
    expect(rowNames()).toEqual(['Unique count', 'Lifetime value', 'spend']);
    expect(box('Lifetime value')).toBeChecked();
    expect(screen.getByText('ltv')).toBeInTheDocument();
  });

  test('a search shows above a list of more than eight rows and filters it', () => {
    const wide = fxMart('wide', [pk('id'), ...Array.from({ length: 9 }, (_, i) => fxField(`m${i}`, 'NUMERIC', i === 3 ? { alias: 'Revenue' } : {})), fxField('d', 'DATE')], [], 'id');
    setup('w', { graph: fxGraph([wide]) }, { classes: [cls('w', 'Wide', 'wide', 0, [])], links: [] });
    expect(screen.getAllByRole('checkbox')).toHaveLength(10);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search metrics' }), { target: { value: 'rev' } });
    expect(rowNames()).toEqual(['Revenue']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search metrics' }), { target: { value: 'm5' } });
    expect(rowNames()).toEqual(['m5']);
  });

  test('eight rows or fewer have no search', () => {
    setup('a');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});

describe('checking and unchecking', () => {
  test('checking adds a metric with the defaults the Fact picker gave, on the card while there is room', () => {
    const { edit } = setup('a');
    fireEvent.click(box('ltv'));
    const added = last(edit).flow.classes[0]!.metrics.at(-1)!;
    expect(added).toEqual({
      id: 'users:ltv:SUM', name: 'ltv', fact: { martId: 'users', measure: { field: 'ltv', fn: 'SUM' }, dateField: 'created_at', kind: 'flow', alias: 'ltv' },
      plan: null, forecast: null, recommended: false, format: 'number', currency: null, onCard: true,
    });
  });

  test('a fourth on-card metric is added off the card', () => {
    const f = flow();
    f.classes[0]!.metrics = ['one', 'two', 'three'].map((n, i) => metric('users', `f${i}`, n, { onCard: true }));
    const { edit } = setup('a', {}, f);
    fireEvent.click(box('ltv'));
    expect(last(edit).flow.classes[0]!.metrics.at(-1)!.onCard).toBe(false);
  });

  test('unchecking removes the metric and clears the arrow metric that named it', () => {
    const f = flow();
    f.classes[0]!.metrics.push(sum('users', 'ltv', 'ltv'));
    f.links[0]!.from.metricId = 'users:ltv:SUM';
    const { edit } = setup('a', {}, f);
    fireEvent.click(box('ltv'));
    const next = last(edit).flow;
    expect(next.classes[0]!.metrics.map((m) => m.id)).toEqual([UID]);
    expect(next.links[0]!.from).toEqual({ classId: 'a', metricId: null });
    expect(next.links[0]!.to).toEqual({ classId: 'b', metricId: OID });
  });

  test('a member sees the same list with everything disabled', () => {
    const f = flow();
    f.classes[0]!.metrics.push(sum('users', 'ltv', 'ltv', { plan: planOf('orders', 'amount') }));
    setup('a', { readOnly: true }, f);
    expect(rowNames()).toEqual(['Unique count', 'ltv', 'spend']);
    for (const c of screen.getAllByRole('checkbox')) expect(c).toBeDisabled();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Orders · amount')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove class' })).toBeNull();
    expect(screen.queryByText('Changes are kept as a draft until you save Settings')).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });
});

describe('saved metrics the list cannot express', () => {
  test('each shows as a checked row at the top with its aggregation in words, and unchecking removes it for good', () => {
    const f = flow();
    f.classes[0]!.metrics.push(
      metric('users', 'spend', 'Spenders', { id: 'users:spend:AVG', fact: { ...fact('users', 'spend'), measure: { field: 'spend', fn: 'AVG' } } }),
      sum('orders', 'amount', 'Order revenue'),
      metric('users', 'ltv', 'Margin', { id: 'users:ltv:calc', fact: { ...fact('users', 'ltv'), measure: { field: 'ltv', fn: null } } }),
      sum('users', 'removed_field', 'Old sum'),
    );
    const { edit } = setup('a', {}, f);
    expect(rowNames()).toEqual(['Unique count', 'Spenders', 'Order revenue', 'Margin', 'Old sum', 'ltv', 'spend']);
    for (const n of ['Unique count', 'Spenders', 'Order revenue', 'Margin', 'Old sum']) expect(box(n)).toBeChecked();
    expect(screen.getByText('by user_id')).toBeInTheDocument();
    expect(screen.getByText('Average of spend')).toBeInTheDocument();
    expect(screen.getByText('Sum of amount in Orders')).toBeInTheDocument();
    expect(screen.getByText('Calculated metric ltv')).toBeInTheDocument();
    expect(screen.getByText('Sum of removed_field')).toBeInTheDocument();
    fireEvent.click(box('Spenders'));
    expect(last(edit).flow.classes[0]!.metrics.map((m) => m.id)).toEqual([UID, 'orders:amount:SUM', 'users:ltv:calc', 'users:removed_field:SUM']);
  });

  test('keeps its plan picker, showing the saved plan', () => {
    setup('a');
    expect(screen.getByRole('combobox', { name: 'Plan of Unique count' })).toHaveValue('Not set');
  });

  test('a class with no count saved still offers the Unique count row, unchecked', () => {
    const f = flow();
    f.classes[0]!.metrics = [];
    setup('a', {}, f);
    expect(rowNames()).toEqual(['Unique count', 'ltv', 'spend']);
    expect(box('Unique count')).not.toBeChecked();
  });
});

describe('the goal class', () => {
  const goalCase = (plan: PlanDef | null = null) => {
    const goal = { ...fact('deals', 'deal_id'), alias: 'Deals won', plan };
    return setup('c', { goal }, flow(), DID);
  };
  test('the critical number is the first row, checked and disabled, with its note, and its plan is read only', () => {
    goalCase(planOf('orders', 'amount'));
    expect(rowNames()).toEqual(['Deals won', 'amount']);
    expect(box('Deals won')).toBeChecked();
    expect(box('Deals won')).toBeDisabled();
    expect(box('Deals won')).toHaveAccessibleDescription('Unique count by deal_id Critical number, set in Setup');
    expect(screen.queryByRole('combobox', { name: 'Plan of Deals won' })).toBeNull();
    expect(screen.getByText('Orders · amount')).toBeInTheDocument();
  });

  test('a goal with no plan reads Not set', () => {
    goalCase();
    expect(screen.getByText('Not set')).toBeInTheDocument();
  });

  test('Remove class is refused with the goal text and no dialog', () => {
    const { edit } = goalCase();
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    expect(edit).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(GOAL);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  test('a class that holds no goal metric is still the goal when it sits on the goal Data Mart', () => {
    const f = flow();
    f.classes[2]!.metrics = [];
    const { edit } = setup('c', { goal: dealsGoal }, f, null);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    expect(edit).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(GOAL);
  });

  test('a goal class added at load shows its goal metric first', () => {
    const goal = { ...fact('deals', 'deal_id'), alias: 'Deals won', plan: null };
    const loaded = withGoalClass({ classes: [cls('a', 'Visitors', 'users', 0, [])], links: [] }, { ...EMPTY_SETUP, goal }, graph);
    const added = loaded.classes.find((c) => c.entityMartId === 'deals')!;
    setup(added.id, { goal }, loaded, targetOf(loaded, goal));
    expect(rowNames()[0]).toBe('Deals won');
    expect(box('Deals won')).toBeDisabled();
  });

  test('another class removes after confirming', () => {
    setup('a', { goal: dealsGoal }, flow(), DID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });
});

describe('the plan of a metric', () => {
  const withLtv = (plan: PlanDef | null = null) => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv', { plan })];
    return f;
  };
  const optionValues = (label: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: label }));
    return within(screen.getByRole('listbox', { name: label })).getAllByRole('option').map((o) => o.getAttribute('data-value'));
  };

  test('appears under a checked row only, and lists Not set, then the summable fields of this Data Mart and of the ones it joins directly, each under its Data Mart', () => {
    setup('a', {}, withLtv());
    expect(screen.queryByRole('combobox', { name: 'Plan of spend' })).toBeNull();
    // the own field ltv is not offered; refunds joins through orders, so it is not a direct join
    expect(optionValues('Plan of ltv')).toEqual(['', key('users', 'spend'), key('orders', 'amount'), key('orders', 'tax')]);
    const list = screen.getByRole('listbox', { name: 'Plan of ltv' });
    expect(within(list).getByRole('option', { name: 'Orders · amount' })).toBeInTheDocument();
  });

  test('is searchable', () => {
    setup('a', {}, withLtv());
    fireEvent.click(screen.getByRole('combobox', { name: 'Plan of ltv' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Plan of ltv' }), { target: { value: 'tax' } });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
  });

  test('picking stores the plan the way the plan picker did, with the first date field of its Data Mart and a daily shape', () => {
    const { edit } = setup('a', {}, withLtv());
    choose('Plan of ltv', 'Orders · amount');
    expect(last(edit).flow.classes[0]!.metrics[0]!.plan).toEqual({ martId: 'orders', measure: { field: 'amount', fn: 'SUM' }, dateField: 'date', shape: 'daily' });
  });

  test('a field of the same Data Mart as the saved plan keeps its date field and shape', () => {
    const { edit } = setup('a', {}, withLtv({ martId: 'orders', measure: { field: 'amount', fn: 'SUM' }, dateField: 'shipped_at', shape: 'cumulative' }));
    choose('Plan of ltv', 'Orders · tax');
    expect(last(edit).flow.classes[0]!.metrics[0]!.plan).toEqual({ martId: 'orders', measure: { field: 'tax', fn: 'SUM' }, dateField: 'shipped_at', shape: 'cumulative' });
  });

  test('Not set clears it', () => {
    const { edit } = setup('a', {}, withLtv(planOf('orders', 'amount')));
    choose('Plan of ltv', 'Not set');
    expect(last(edit).flow.classes[0]!.metrics[0]!.plan).toBeNull();
  });

  test('a saved plan outside the offered fields still shows as the current value', () => {
    setup('a', {}, withLtv(planOf('refunds', 'refunded')));
    expect(screen.getByRole('combobox', { name: 'Plan of ltv' })).toHaveValue('Refunds · refunded');
  });

  test('an extra row keeps a plan picker that stores the plan', () => {
    const { edit } = setup('a');
    choose('Plan of Unique count', 'Orders · amount');
    expect(last(edit).flow.classes[0]!.metrics[0]!.plan).toEqual({ martId: 'orders', measure: { field: 'amount', fn: 'SUM' }, dateField: 'date', shape: 'daily' });
  });
});

describe('no field is both a metric and a plan', () => {
  test('a field that is the plan of a metric of the class is disabled in the list, unchecked, and says whose plan it is', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv', { plan: planOf('users', 'spend', 'created_at') })];
    const { edit } = setup('a', {}, f);
    expect(box('spend')).not.toBeChecked();
    expect(box('spend')).toBeDisabled();
    expect(box('spend')).toHaveAccessibleDescription('Plan of ltv');
    fireEvent.click(box('spend'));
    expect(edit).not.toHaveBeenCalled();
  });

  test('a field checked as a metric is a disabled option of the plan picker with a hint, and a metric own field is not offered', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv'), sum('users', 'spend', 'spend')];
    setup('a', {}, f);
    fireEvent.click(screen.getByRole('combobox', { name: 'Plan of ltv' }));
    const list = screen.getByRole('listbox', { name: 'Plan of ltv' });
    const spend = within(list).getByRole('option', { name: /Users · spend/ });
    expect(spend).toHaveAttribute('aria-disabled', 'true');
    expect(spend).toHaveTextContent('Checked as a metric');
    expect(within(list).queryByRole('option', { name: /Users · ltv/ })).toBeNull();
    fireEvent.click(spend);
    expect(screen.getByRole('listbox', { name: 'Plan of ltv' })).toBeInTheDocument();
  });

  test('the plan of the goal, set in Setup, disables that field too', () => {
    const goal = { ...fact('deals', 'deal_id'), alias: 'Deals won', plan: planOf('deals', 'amount') };
    setup('c', { goal }, flow(), DID);
    expect(box('amount')).toBeDisabled();
    expect(box('amount')).toHaveAccessibleDescription('Plan of Deals won');
  });
});

describe('what the sheet no longer shows stays as saved', () => {
  const rich = (): FlowSettings => {
    const f = flow();
    f.classes[0] = {
      ...f.classes[0]!, dimensions: ['channel'],
      metrics: [
        metric('users', 'user_id', 'Users', { fact: fact('users', 'user_id', 'created_at'), format: 'percent', onCard: true, recommended: true, forecast: { kind: 'trend' }, plan: planOf('orders', 'amount', 'shipped_at') }),
        sum('users', 'spend', 'Spend', { format: 'currency', currency: 'EUR', forecast: { kind: 'mart', def: { martId: 'orders', measure: { field: 'amount', fn: 'SUM' }, dateField: 'date' } }, plan: { ...planOf('orders', 'tax'), shape: 'cumulative' } }),
      ],
    };
    return f;
  };

  test('checking and unchecking one metric rewrites nothing else', () => {
    const before = JSON.stringify(rich());
    const { edit } = setup('a', {}, rich());
    fireEvent.click(box('ltv'));
    const next = last(edit).flow;
    const added = next.classes[0]!.metrics.at(-1)!;
    expect(added.id).toBe('users:ltv:SUM');
    const trimmed = { ...next, classes: next.classes.map((c, i) => (i === 0 ? { ...c, metrics: c.metrics.slice(0, -1) } : c)) };
    expect(JSON.stringify(trimmed)).toBe(before);
  });

  /** A project with a goal and everything the legacy keys store. */
  const project = (base: FlowSettings, keyUsers: string = UID) => ({
    ...EMPTY_SETUP, goal: dealsGoal, flow: base, coreClasses: ['users', 'orders'],
    classes: {
      users: { keyMetricId: keyUsers, shown: [fact('users', 'user_id', 'created_at'), ...(keyUsers === 'users:ltv:SUM' ? [sum('users', 'ltv', 'ltv').fact] : [])] },
      orders: { keyMetricId: OID, shown: [fact('orders', 'order_id')] },
      deals: { keyMetricId: DID, shown: [fact('deals', 'deal_id')] },
    },
    plans: { 'users:ltv:SUM': planOf('orders', 'amount') }, formats: { [UID]: { format: 'percent' as const, currency: null }, 'users:ltv:SUM': { format: 'currency' as const, currency: 'EUR' } },
  });
  const flowOf = (ltv: boolean): FlowSettings => {
    const f = rich();
    if (ltv) f.classes[0]!.metrics.push(sum('users', 'ltv', 'ltv', { onCard: true, format: 'currency', currency: 'EUR', plan: planOf('orders', 'amount') }));
    return f;
  };
  const without = (s: ProjectSettingsV5, id: string): ProjectSettingsV5 => ({
    ...s, formats: Object.fromEntries(Object.entries(s.formats).filter(([k]) => k !== id)), plans: Object.fromEntries(Object.entries(s.plans).filter(([k]) => k !== id)),
    classes: Object.fromEntries(Object.entries(s.classes).map(([k, c]) => [k, { ...c, shown: c.shown.filter((f) => `${f.martId}:${f.measure.field}:${f.measure.fn}` !== id) }])),
    flow: s.flow && { ...s.flow, classes: s.flow.classes.map((c) => ({ ...c, metrics: c.metrics.filter((m) => m.id !== id) })) },
  });

  test('load, open the sheet, check one metric and save: the whole result differs from an untouched save by the new metric only', () => {
    const base = flowOf(false);
    const settings = project(base);
    const { edit } = setup('a', { goal: dealsGoal, stored: { plans: settings.plans, formats: settings.formats } }, base, DID);
    fireEvent.click(box('ltv'));
    const checked = applyFlow(settings, last(edit));
    const untouched = applyFlow(settings, { flow: base });
    expect(checked.classes.users!.shown.map((f) => f.measure.field)).toContain('ltv');
    expect(checked.formats['users:ltv:SUM']).toBeDefined();
    expect(JSON.stringify(without(checked, 'users:ltv:SUM'))).toBe(JSON.stringify(without(untouched, 'users:ltv:SUM')));
    expect(checked.classes.users!.keyMetricId).toBe(UID);
  });

  test('unchecking one metric and saving differs from an untouched save by that metric only, and the key moves only when the key itself was unchecked', () => {
    const base = flowOf(true);
    const settings = project(base);
    const { edit } = setup('a', { goal: dealsGoal }, base, DID);
    fireEvent.click(box('ltv'));
    const unchecked = applyFlow(settings, last(edit));
    const untouched = applyFlow(settings, { flow: base });
    expect(JSON.stringify(without(unchecked, 'users:ltv:SUM'))).toBe(JSON.stringify(without(untouched, 'users:ltv:SUM')));
    expect(unchecked.classes.users!.shown.map((f) => f.measure.field)).toEqual(['user_id']);
    expect(unchecked.classes.users!.keyMetricId).toBe(UID);
    cleanup();
    const keyed = project(base, 'users:ltv:SUM');
    const again = setup('a', { goal: dealsGoal }, base, DID);
    fireEvent.click(box('ltv'));
    expect(applyFlow(keyed, last(again.edit)).classes.users!.keyMetricId).toBe(UID);
  });

  test('opening the sheet and closing it stages nothing', () => {
    const { edit, onClose } = setup('a', {}, rich());
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(edit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  test('unchecking a metric changes only that metric and the arrow ends that named it', () => {
    const f = rich();
    const { edit } = setup('a', {}, f);
    fireEvent.click(box('Spend'));
    const next = last(edit).flow;
    expect(next.classes[0]!.dimensions).toEqual(['channel']);
    expect(next.classes[0]!.metrics).toEqual([f.classes[0]!.metrics[0]]);
    expect(next.links).toEqual(f.links);
  });
});

describe('accessibility', () => {
  test('each checkbox is named by its metric and described by its muted text and the reason it is off', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'Lifetime value', { plan: planOf('users', 'spend', 'created_at') }), metric('users', 'user_id', 'Users')];
    setup('a', {}, f);
    expect(box('Lifetime value')).toHaveAccessibleDescription('ltv');
    expect(box('Unique count')).toHaveAccessibleDescription('by user_id');
    expect(box('spend')).toBeDisabled();
    expect(box('spend')).toHaveAccessibleDescription('Plan of Lifetime value');
    expect(screen.getByRole('combobox', { name: 'Plan of Lifetime value' })).toHaveValue('Users · spend');
  });

  test('a checkbox takes focus and toggles from the keyboard', () => {
    const { edit } = setup('a');
    box('ltv').focus();
    expect(box('ltv')).toHaveFocus();
    fireEvent.click(box('ltv'));
    expect(last(edit).flow.classes[0]!.metrics.at(-1)!.id).toBe('users:ltv:SUM');
  });
});

describe('inside the sheet', () => {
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

  test('a plan dropdown opens above the sheet, picks by keyboard, and Escape closes only the list', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv')];
    const { edit, onClose } = setup('a', {}, f, null, true);
    const plan = screen.getByRole('combobox', { name: 'Plan of ltv' });
    plan.focus();
    fireEvent.keyDown(plan, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox', { name: 'Plan of ltv' });
    expect(list.closest('[inert]')).toBeNull();
    expect(list.closest('.gy-sheet')).not.toBeNull();
    fireEvent.change(plan, { target: { value: 'tax' } });
    fireEvent.keyDown(plan, { key: 'Enter' });
    expect(last(edit).flow.classes[0]!.metrics[0]!.plan!.measure.field).toBe('tax');
    fireEvent.keyDown(plan, { key: 'ArrowDown' });
    fireEvent.keyDown(plan, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Sheet' })).toBeInTheDocument();
  });
});

describe('removing a class', () => {
  test('a class in the row gets the row wording', () => {
    setup('x', {}, { classes: [cls('x', 'Loose', 'users', 0, [])], links: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Loose and its metrics will be removed.');
  });

  test('removes its links after confirming and says where the classes that lead to it go', () => {
    const { edit } = setup('b', { goal: dealsGoal }, flow(), DID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The classes that lead to it move to the row below the canvas.');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove class' }));
    const next = last(edit).flow;
    expect(next.classes.map((c) => c.id)).toEqual(['a', 'c']);
    expect(next.links).toEqual([]);
  });

  test('a class nothing leads to keeps the short text', () => {
    setup('a', { goal: dealsGoal }, flow(), DID);
    fireEvent.click(screen.getByRole('button', { name: 'Remove class' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('The class and the links that touch it will be removed.');
  });
});

describe('rows and what stands behind them', () => {
  const gl = (plan: PlanDef | null = null) => ({ martId: 'deals', measure: { field: 'amount', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Net', plan });

  test('a goal that sums a listed field takes that field place, no second row', () => {
    const f = flow();
    f.classes[2]!.metrics = [sum('deals', 'amount', 'Revenue', { onCard: true })];
    setup('c', { goal: gl() }, f, 'deals:amount:SUM');
    expect(rowNames()).toEqual(['Net', 'Unique count']);
    expect(box('Net')).toBeChecked();
    expect(box('Net')).toBeDisabled();
  });

  test('a check or a plan pick in the goal class never writes the goal alias, date or plan into the flow', () => {
    const f = flow();
    f.classes[2]!.metrics = [metric('deals', 'deal_id', 'Deals created', { fact: fact('deals', 'deal_id', 'date') })];
    const goal = { ...fact('deals', 'deal_id'), alias: 'Deals won', dateField: 'signed', plan: planOf('orders', 'amount') };
    const { edit } = setup('c', { goal }, f, DID);
    fireEvent.click(box('amount'));
    const m = last(edit).flow.classes[2]!.metrics[0]!;
    expect(m.name).toBe('Deals created');
    expect(m.fact.dateField).toBe('date');
    expect(m.plan).toBeNull();
  });

  test('checking a metric seeds it from the one saved in the loaded flow, so unchecking and checking again restores it', () => {
    const saved = sum('orders', 'amount', 'Gross', { plan: planOf('refunds', 'refunded'), format: 'percent', forecast: { kind: 'trend' }, onCard: false, recommended: true });
    const loaded: FlowSettings = { classes: [cls('b', 'Buyers', 'orders', 0, [saved])], links: [] };
    const { edit } = setup('b', { saved: loaded }, { classes: [cls('b', 'Buyers', 'orders', 0, [])], links: [] });
    fireEvent.click(box('amount'));
    expect(last(edit).flow.classes[0]!.metrics[0]).toEqual({ ...saved, fact: { ...saved.fact, dateField: 'date' } });
  });

  test('without a saved metric it takes the stored plan and format of its id, then the defaults', () => {
    const stored = { plans: { 'orders:amount:SUM': planOf('refunds', 'refunded') }, formats: { 'orders:amount:SUM': { format: 'currency' as const, currency: 'EUR' } } };
    const { edit } = setup('b', { stored }, { classes: [cls('b', 'Buyers', 'orders', 0, [])], links: [] });
    fireEvent.click(box('amount'));
    expect(last(edit).flow.classes[0]!.metrics[0]).toMatchObject({ name: 'amount', plan: planOf('refunds', 'refunded'), format: 'currency', currency: 'EUR', forecast: null, recommended: false, onCard: true });
    cleanup();
    const { edit: again } = setup('b', { stored }, { classes: [cls('b', 'Buyers', 'orders', 0, [])], links: [] });
    fireEvent.click(box('tax'));
    expect(last(again).flow.classes[0]!.metrics[0]).toMatchObject({ plan: null, format: 'number' });
  });

  test('a Data Mart that cannot be read says so, shows saved metrics as plain checked rows and the saved date field disabled', () => {
    const lost: FlowSettings = { classes: [cls('x', 'Ghost', 'ghost', 0, [sum('ghost', 'alpha', 'Alpha', { fact: { ...sum('ghost', 'alpha', 'Alpha').fact, dateField: 'seen_at' } }), { ...metric('ghost', 'id', 'Ghosts'), fact: { ...fact('ghost', 'id', 'seen_at') } }])], links: [] };
    const { edit } = setup('x', { graph: fxGraph([]) }, lost);
    expect(screen.getByText("This Data Mart couldn't be read.")).toBeInTheDocument();
    expect(rowNames()).toEqual(['Alpha', 'Ghosts']);
    expect(screen.queryByText(/Sum of|Count distinct of/)).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Date field of Ghost' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Date field of Ghost' })).toHaveValue('seen_at');
    expect(edit).not.toHaveBeenCalled();
  });

  test('a unique count reads "Unique count by" its key, a composite one by every key field', () => {
    const comp = fxMart('comp', [pk('a'), pk('b'), fxField('n', 'NUMERIC'), fxField('d', 'DATE')], [], ['a', 'b']);
    const one = fxMart('one', [pk('id'), fxField('n', 'NUMERIC'), fxField('d', 'DATE')], [], 'id');
    setup('x', { graph: fxGraph([comp, one]) }, { classes: [cls('x', 'Comp', 'comp', 0, [metric('comp', 'a', 'Pairs')]), cls('y', 'One', 'one', 1, [metric('one', 'id', 'Ones')])], links: [] });
    expect(screen.getByText('by a + b')).toBeInTheDocument();
    cleanup();
    setup('y', { graph: fxGraph([comp, one]) }, { classes: [cls('x', 'Comp', 'comp', 0, [metric('comp', 'a', 'Pairs')]), cls('y', 'One', 'one', 1, [metric('one', 'id', 'Ones')])], links: [] });
    expect(screen.getByText('by id')).toBeInTheDocument();
  });

  test('an extra row on a joined Data Mart has no plan picker, and its saved plan stays', () => {
    const f = flow();
    f.classes[0]!.metrics.push(sum('orders', 'amount', 'Order revenue', { plan: planOf('orders', 'tax') }));
    const { edit } = setup('a', {}, f);
    expect(screen.getByText('Sum of amount in Orders')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Plan of Order revenue' })).toBeNull();
    fireEvent.click(box('ltv'));
    expect(last(edit).flow.classes[0]!.metrics[1]).toEqual(f.classes[0]!.metrics[1]);
  });

  test('two stored metrics with the same fact are two rows, and unchecking one removes only it', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv one'), sum('users', 'ltv', 'ltv two')];
    const { edit } = setup('a', {}, f);
    expect(rowNames()).toEqual(['Unique count', 'ltv two', 'ltv one', 'spend']);
    expect(spy.mock.calls.filter((c) => String(c[0]).includes('same key'))).toHaveLength(0);
    spy.mockRestore();
    fireEvent.click(box('ltv two'));
    expect(last(edit).flow.classes[0]!.metrics.map((m) => m.name)).toEqual(['ltv one']);
    fireEvent.click(box('ltv one'));
    expect(last(edit).flow.classes[0]!.metrics.map((m) => m.name)).toEqual(['ltv two']);
  });

  test('a field that is both checked and the plan of another metric stays checked and enabled, and its plan option is off', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv'), sum('users', 'spend', 'spend', { plan: planOf('users', 'ltv', 'created_at') })];
    setup('a', {}, f);
    expect(box('ltv')).toBeChecked();
    expect(box('ltv')).toBeEnabled();
    fireEvent.click(screen.getByRole('combobox', { name: 'Plan of spend' }));
    expect(within(screen.getByRole('listbox', { name: 'Plan of spend' })).getByRole('option', { name: /Users · ltv/ })).toHaveAttribute('aria-disabled', 'true');
  });

  test('a saved plan on a joined Data Mart with no date field shows as the current value', () => {
    const nodate = fxMart('nodate', [pk('id'), fxField('quota', 'NUMERIC')], [], 'id');
    const host = fxMart('host', [pk('hid'), fxField('v', 'NUMERIC'), fxField('d', 'DATE')], [{ aliasPath: 'nodate', dataMartId: 'nodate' }], 'hid');
    const f: FlowSettings = { classes: [cls('h', 'Host', 'host', 0, [sum('host', 'v', 'v', { plan: planOf('nodate', 'quota') })])], links: [] };
    setup('h', { graph: fxGraph([host, nodate]) }, f);
    expect(screen.getByRole('combobox', { name: 'Plan of v' })).toHaveValue('Nodate · quota');
    fireEvent.click(screen.getByRole('combobox', { name: 'Plan of v' }));
    expect(within(screen.getByRole('listbox')).queryByRole('option', { name: /Nodate · quota/ })).not.toBeNull();
  });

  test('typing a Data Mart name in the plan list finds its fields', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv')];
    setup('a', {}, f);
    fireEvent.click(screen.getByRole('combobox', { name: 'Plan of ltv' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Plan of ltv' }), { target: { value: 'orders' } });
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((o) => o.getAttribute('aria-label')!.startsWith('Orders'))).toBe(true);
  });

  test('a pick by pointer keeps the sheet open, and Blur closes an open list without losing the sheet', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv')];
    const { edit, onClose } = setup('a', {}, f, null, true);
    const plan = screen.getByRole('combobox', { name: 'Plan of ltv' });
    fireEvent.click(plan);
    const option = within(screen.getByRole('listbox', { name: 'Plan of ltv' })).getByRole('option', { name: 'Orders · tax' });
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(last(edit).flow.classes[0]!.metrics[0]!.plan!.measure.field).toBe('tax');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(plan);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.blur(plan);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Sheet' })).toBeInTheDocument();
  });

  test('a member never stages anything', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv', { plan: planOf('orders', 'amount') })];
    const { edit, onClose } = setup('a', { readOnly: true }, f);
    for (const c of screen.getAllByRole('checkbox')) fireEvent.click(c);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(edit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('a gone date field is warned about until a pick in the Date field block clears it', () => {
    const f: FlowSettings = { classes: [cls('b', 'Buyers', 'orders', 0, [{ ...sum('orders', 'amount', 'amount'), fact: { ...sum('orders', 'amount', 'amount').fact, dateField: 'removed_at' } }])], links: [] };
    expect(flowWarnings(f, graph, null).map((w) => w.text)).toContain("removed_at isn't in Orders any more");
    const { edit } = setup('b', {}, f);
    fireEvent.click(screen.getByRole('combobox', { name: 'Date field of Buyers' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'shipped_at' }));
    expect(flowWarnings(last(edit).flow, graph, null)).toEqual([]);
  });

  test('the Date field block has no label that only repeats its heading', () => {
    setup('b', {}, { classes: [cls('b', 'Buyers', 'orders', 0, [])], links: [] });
    expect(document.querySelector('label[for]')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Date field of Buyers' })).toBeInTheDocument();
  });
});

describe('restoring a metric', () => {
  let latest: FlowDraft = { flow: flow() };
  const host = (saved: FlowSettings, start: FlowSettings, extra: Partial<ValueFlowState> = {}) => {
    const Host = () => {
      const [d, setD] = useState<FlowDraft>({ flow: start });
      latest = d;
      const state: ValueFlowState = { draft: d, target: null, goal: null, setTarget: vi.fn(), saved, graph, model: null, skipped: [], warnings: [], readOnly: false, edit: setD, open: vi.fn(), notice: null, ...extra };
      return <ClassPanel state={state} classId="a" onClose={vi.fn()} />;
    };
    return render(<Host />);
  };

  test('a restored metric keeps its place on the card only while there is room', () => {
    const three = [sum('users', 'ltv', 'ltv', { onCard: true }), metric('users', 'user_id', 'A', { onCard: true }), { ...metric('users', 'channel', 'B', { onCard: true }), id: 'users:channel:COUNT' }];
    const saved: FlowSettings = { classes: [cls('a', 'Visitors', 'users', 0, three)], links: [] };
    host(saved, saved);
    fireEvent.click(box('ltv'));
    fireEvent.click(box('spend'));
    fireEvent.click(box('ltv'));
    expect(latest.flow.classes[0]!.metrics.filter((m) => m.onCard)).toHaveLength(3);
    expect(latest.flow.classes[0]!.metrics).toHaveLength(4);
  });

  test('a seeded plan is dropped when its field is checked as a metric of the class', () => {
    const saved: FlowSettings = { classes: [cls('a', 'Visitors', 'users', 0, [sum('users', 'ltv', 'ltv', { plan: planOf('users', 'spend', 'created_at') })])], links: [] };
    const start: FlowSettings = { classes: [cls('a', 'Visitors', 'users', 0, [sum('users', 'spend', 'spend')])], links: [] };
    host(saved, start);
    fireEvent.click(box('ltv'));
    expect(screen.getByRole('combobox', { name: 'Plan of ltv' })).toHaveValue('Not set');
    cleanup();
    const { edit } = setup('a', { stored: { plans: { 'users:ltv:SUM': planOf('users', 'spend', 'created_at') }, formats: {} } }, start);
    fireEvent.click(box('ltv'));
    expect(last(edit).flow.classes[0]!.metrics.at(-1)!.plan).toBeNull();
  });

  test('a duplicate copy of the goal metric that is not the locked row can be unchecked', () => {
    const f = flow();
    f.classes[2]!.metrics = [metric('deals', 'deal_id', 'Deals created'), metric('deals', 'deal_id', 'Deals again')];
    const { edit } = setup('c', { goal: dealsGoal }, f, DID);
    expect(box('Deals again')).toBeEnabled();
    fireEvent.click(box('Deals again'));
    expect(last(edit).flow.classes[2]!.metrics.map((m) => m.name)).toEqual(['Deals created']);
  });

  test('clicking the Plan label focuses its combobox', () => {
    const f = flow();
    f.classes[0]!.metrics = [sum('users', 'ltv', 'ltv')];
    setup('a', {}, f);
    fireEvent.click(screen.getByText('Plan'));
    expect(screen.getByRole('combobox', { name: 'Plan of ltv' })).toHaveFocus();
  });
});

describe('the Unique count row', () => {
  const bare = (id: string, mart: string, metrics: FlowMetric[] = []): FlowSettings => ({ classes: [cls(id, 'Class', mart, 0, metrics)], links: [] });
  const comp = fxMart('comp', [pk('a'), pk('b'), fxField('n', 'NUMERIC'), fxField('d', 'DATE')], [], ['a', 'b']);
  const keyless = fxMart('keyless', [fxField('n', 'NUMERIC'), fxField('d', 'DATE')], [], undefined);
  const g = fxGraph([users, orders, comp, keyless]);
  const UNIQUE = 'Unique count';

  test('is the first row, unchecked, named by "by <key>", and the sums follow', () => {
    setup('a', {}, bare('a', 'users'));
    expect(rowNames()).toEqual([UNIQUE, 'ltv', 'spend']);
    expect(box(UNIQUE)).not.toBeChecked();
    expect(box(UNIQUE)).toHaveAccessibleDescription('by user_id');
  });

  test('a composite key reads "by a + b"', () => {
    setup('a', { graph: g }, bare('a', 'comp'));
    expect(box(UNIQUE)).toHaveAccessibleDescription('by a + b');
  });

  test('is not offered when the Data Mart cannot be counted', () => {
    setup('a', { graph: g }, bare('a', 'keyless'));
    expect(rowNames()).toEqual(['n']);
  });

  test('checking writes the unique count the old editor made, with the class date field, on the card', () => {
    const { edit } = setup('a', {}, bare('a', 'users'));
    fireEvent.click(box(UNIQUE));
    expect(last(edit).flow.classes[0]!.metrics).toEqual([{
      id: UID, name: 'users', fact: { martId: 'users', measure: { field: 'user_id', fn: 'COUNT_DISTINCT' }, dateField: 'created_at', kind: 'flow', alias: 'users' },
      plan: null, forecast: null, recommended: false, format: 'number', currency: null, onCard: true,
    }]);
  });

  test('checking takes the date field the class shares, and goes off the card when the card is full', () => {
    const f = bare('a', 'users', ['one', 'two', 'three'].map((n, i) => sum('users', i === 0 ? 'ltv' : i === 1 ? 'spend' : 'zzz', n, { onCard: true, fact: { ...sum('users', 'ltv', 'x').fact, measure: { field: i === 0 ? 'ltv' : i === 1 ? 'spend' : 'zzz', fn: 'SUM' }, dateField: 'created_at' } })));
    const { edit } = setup('a', {}, f);
    fireEvent.click(box(UNIQUE));
    const added = last(edit).flow.classes[0]!.metrics.at(-1)!;
    expect(added.id).toBe(UID);
    expect(added.fact.dateField).toBe('created_at');
    expect(added.onCard).toBe(false);
  });

  test('seeds from the saved metric, then from the stored plan and format, like any row', () => {
    const saved = metric('users', 'user_id', 'Visitors', { plan: planOf('users', 'ltv', 'created_at'), format: 'percent', onCard: false, recommended: true });
    const { edit } = setup('a', { saved: bare('a', 'users', [saved]) }, bare('a', 'users'));
    fireEvent.click(box(UNIQUE));
    expect(last(edit).flow.classes[0]!.metrics[0]).toEqual({ ...saved, fact: { ...saved.fact, dateField: 'created_at' } });
    cleanup();
    const stored = { plans: { [UID]: planOf('users', 'spend', 'created_at') }, formats: { [UID]: { format: 'currency' as const, currency: 'EUR' } } };
    const { edit: again } = setup('a', { stored }, bare('a', 'users'));
    fireEvent.click(box(UNIQUE));
    expect(last(again).flow.classes[0]!.metrics[0]).toMatchObject({ plan: planOf('users', 'spend', 'created_at'), format: 'currency', currency: 'EUR' });
  });

  test('a saved unique count of the key is this row, checked, and unchecking removes it', () => {
    const { edit } = setup('a', {}, bare('a', 'users', [metric('users', 'user_id', 'Visitors')]));
    expect(rowNames()).toEqual([UNIQUE, 'ltv', 'spend']);
    expect(box(UNIQUE)).toBeChecked();
    fireEvent.click(box(UNIQUE));
    expect(last(edit).flow.classes[0]!.metrics).toEqual([]);
  });

  test('a count distinct of another field, or of a key that is not the class key, stays an extra row', () => {
    const f = bare('a', 'comp', [metric('comp', 'b', 'Bs'), metric('comp', 'n', 'Ns')]);
    setup('a', { graph: g }, f);
    expect(rowNames()).toEqual([UNIQUE, 'Bs', 'Ns', 'n']);
    expect(box(UNIQUE)).not.toBeChecked();
    expect(box('Bs')).toBeChecked();
  });

  test('a checked row has the plan picker, and a plan field of the class is disabled in the list under the row name', () => {
    const { edit } = setup('a', {}, bare('a', 'users', [metric('users', 'user_id', 'Visitors')]));
    expect(screen.getByRole('combobox', { name: 'Plan of Unique count' })).toHaveValue('Not set');
    expect(box('spend')).not.toBeDisabled();
    choose('Plan of Unique count', 'Users · spend');
    expect(last(edit).flow.classes[0]!.metrics[0]!.plan).toMatchObject({ martId: 'users', measure: { field: 'spend', fn: 'SUM' } });
  });

  test('a field that is the plan of the Unique count row is disabled and says "Plan of Unique count"', () => {
    setup('a', {}, bare('a', 'users', [metric('users', 'user_id', 'Visitors', { plan: planOf('users', 'spend', 'created_at') })]));
    expect(box('spend')).toBeDisabled();
    expect(box('spend')).not.toBeChecked();
    expect(box('spend')).toHaveAccessibleDescription('Plan of Unique count');
  });

  test('a checkbox keeps focus after a toggle, the Unique count row and a sum row alike', () => {
    const Host = () => {
      const [f, setF] = useState(bare('a', 'users'));
      const state: ValueFlowState = { draft: { flow: f }, target: null, goal: null, saved: null, graph, model: null, skipped: [], warnings: [], readOnly: false, edit: (d) => setF(d.flow), setTarget: vi.fn(), open: vi.fn(), notice: null };
      return <ClassPanel state={state} classId="a" onClose={vi.fn()} />;
    };
    render(<Host />);
    for (const name of ['Unique count', 'ltv']) {
      box(name).focus();
      fireEvent.click(box(name));
      expect(box(name)).toBeChecked();
      expect(box(name)).toHaveFocus();
      fireEvent.click(box(name));
      expect(box(name)).not.toBeChecked();
      expect(box(name)).toHaveFocus();
    }
  });

  test('a goal that is the unique count of the Data Mart takes the place of the row, no second row', () => {
    setup('c', { goal: { ...fact('deals', 'deal_id'), alias: 'Deals won', plan: null } }, flow(), DID);
    expect(rowNames()).toEqual(['Deals won', 'amount']);
  });

  test('comes right after the locked goal row when the goal sums a field', () => {
    const f = flow();
    f.classes[2]!.metrics = [sum('deals', 'amount', 'Revenue', { onCard: true })];
    setup('c', { goal: { martId: 'deals', measure: { field: 'amount', fn: 'SUM' }, dateField: 'date', kind: 'flow', alias: 'Net', plan: null } }, f, 'deals:amount:SUM');
    expect(rowNames()).toEqual(['Net', UNIQUE]);
  });

  test('a member sees it disabled', () => {
    setup('a', { readOnly: true }, bare('a', 'users'));
    expect(box(UNIQUE)).toBeDisabled();
  });
});
