import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { SetupTab } from '../ui/SetupTab';
import { useSetup } from './useSetup';
import { memoryCollections } from '../store/collections';
import { loadSetup, loadSuggestions } from '../store/settings';
import { fakeOwox } from '../owox/fake';

const recOf = (r: { current: { props: { rows: { id: string; options: { id: string; recommended: boolean }[] }[] } } }, id: string) => r.current.props.rows.find((x) => x.id === id)!.options.find((o) => o.recommended)!.id;
const owox = () => fakeOwox({
  projectDescription: 'We sell shoes', contexts: [],
  marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
  details: { orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'refunds', type: 'NUMERIC', isPrimaryKey: false }] } },
  blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] } },
  rows: () => [],
});

test('a new project is blocked; accepting the recommended critical number derives a model only after Save', async () => {
  const onModel = vi.fn();
  const store = memoryCollections();
  const { result } = renderHook(() => useSetup({ owox: owox(), store, generateWith: null, isAdmin: true, by: 'Ann', projectId: 'p1', now: () => new Date('2026-11-14T10:00:00Z'), open: vi.fn(), onModel }));
  await act(() => result.current.reload());
  expect(onModel.mock.calls.at(-1)![0]).toMatchObject({ ok: false, blocked: { code: 'NO_GOAL' } });
  const rowMetric = result.current.props.rows.find((r) => r.id === 'goal.metric')!;
  const bar = () => result.current.props.rows.filter((r) => r.state === 'done').length;
  const before = bar();
  await act(async () => result.current.props.onPick('goal.metric', rowMetric.options.find((o) => o.recommended)!.id));
  expect(result.current.props.dirty).toBe(1);
  expect(result.current.props.picked).toEqual({ 'goal.metric': rowMetric.options.find((o) => o.recommended)!.id });
  // staged: the rows follow the draft, nothing is written and the canvas model is untouched
  expect(result.current.props.rows.find((r) => r.id === 'goal.metric')!.state).toBe('done');
  expect(bar()).toBeGreaterThan(before);
  expect(result.current.props.savedOpen.has('goal.metric')).toBe(true);
  expect(result.current.settings!.goal).toBeNull();
  expect(onModel).toHaveBeenCalledTimes(1);
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(onModel.mock.calls.at(-1)![0]).toMatchObject({ ok: true }));
  expect(result.current.props.dirty).toBe(0);
  expect(result.current.settings!.goal?.measure.field).toBe('revenue');
});

test('a member never calls the AI', async () => {
  const generateWith = vi.fn(async () => ({ pick: 0 }));
  const { result } = renderHook(() => useSetup({ owox: owox(), store: memoryCollections(), generateWith, isAdmin: false, by: 'Bob', projectId: 'p1', now: () => new Date(), open: vi.fn(), onModel: vi.fn() }));
  await act(() => result.current.reload());
  expect(generateWith).not.toHaveBeenCalled();
});

test('an admin with AI caches the picks under the facts hash and does not ask again', async () => {
  const store = memoryCollections();
  const generateWith = vi.fn(async () => ({ pick: 0 }));
  const args = { owox: owox(), store, generateWith, isAdmin: true, by: 'Ann', projectId: 'p1', now: () => new Date(), open: vi.fn(), onModel: vi.fn() };
  const first = renderHook(() => useSetup(args));
  await act(() => first.result.current.reload());
  await waitFor(() => expect(first.result.current.props.rows.every((r) => !r.aiPending)).toBe(true));
  const calls = generateWith.mock.calls.length;
  expect(calls).toBeGreaterThan(0);
  const second = renderHook(() => useSetup(args));
  await act(() => second.result.current.reload());
  expect(generateWith.mock.calls.length).toBe(calls);
});

test('a conflicting Save says who changed setup, reloads and keeps the picks', async () => {
  const store = memoryCollections();
  const args = { owox: owox(), store, generateWith: null, isAdmin: true, by: 'Ann', projectId: 'p1', now: () => new Date('2026-11-14T10:00:00Z'), open: vi.fn(), onModel: vi.fn() };
  const { result } = renderHook(() => useSetup(args));
  await act(() => result.current.reload());
  const { saveSetup, loadSetup } = await import('../store/settings');
  const base = (await loadSetup(store)).settings;
  await saveSetup(store, base, { ...base, thresholdPct: 30 }, 'Bob', new Date('2026-11-14T09:05:00Z'));
  const row = result.current.props.rows.find((r) => r.id === 'goal.metric')!;
  await act(async () => result.current.props.onPick('goal.metric', row.options.find((o) => o.recommended)!.id));
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.message).toMatch(/^Bob changed setup at \d\d:\d\d\. Reloaded\.$/));
  expect(result.current.settings!.thresholdPct).toBe(30);
  // the picks stay, and a second Save replays them on the newly saved settings
  expect(result.current.props.dirty).toBe(1);
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect(result.current.props.message).toBeNull();
  expect(result.current.settings).toMatchObject({ thresholdPct: 30, goal: { measure: { field: 'revenue' } } });
});

const adminArgs = (store: ReturnType<typeof memoryCollections>, generateWith: (p: string, s: unknown) => Promise<unknown>, over: Record<string, unknown> = {}) =>
  ({ owox: owox(), store, generateWith: generateWith as never, isAdmin: true, by: 'Ann', projectId: 'p1', now: () => new Date('2026-11-14T10:00:00Z'), open: vi.fn(), onModel: vi.fn(), ...over });
const items = async (store: ReturnType<typeof memoryCollections>) => (await loadSuggestions(store))?.items ?? {};

const twoMarts = () => fakeOwox({
  projectDescription: 'We sell shoes', contexts: [],
  marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }, { id: 'ads', title: 'Ads', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
  details: {
    orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'revenue_plan', type: 'NUMERIC', isPrimaryKey: false }, { name: 'items', type: 'INTEGER', isPrimaryKey: false }] },
    ads: { id: 'ads', title: 'Ads', fields: [{ name: 'ad_id', type: 'STRING', isPrimaryKey: true }, { name: 'created', type: 'DATE', isPrimaryKey: false }, { name: 'cost', type: 'NUMERIC', isPrimaryKey: false }, { name: 'budget_target', type: 'NUMERIC', isPrimaryKey: false }] },
  },
  blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] }, ads: { availableSources: [], mainUniqueCountKeyFields: ['ad_id'], blendedFields: [] } },
  rows: () => [],
});

test('a cached doc missing one row is asked for that row only', async () => {
  const store = memoryCollections();
  const generateWith = vi.fn(async () => ({ pick: 0 }));
  const first = renderHook(() => useSetup(adminArgs(store, generateWith)));
  await act(() => first.result.current.reload());
  await waitFor(async () => expect(Object.keys(await items(store)).length).toBeGreaterThan(0));
  await waitFor(() => expect(first.result.current.props.rows.every((r) => !r.aiPending)).toBe(true));
  const doc = (await loadSuggestions(store))!;
  const [dropped, ...rest] = Object.keys(doc.items);
  await store.collections('suggestions').put('current', { ...doc, items: Object.fromEntries(rest.map((k) => [k, doc.items[k]!])) });
  generateWith.mockClear();
  const second = renderHook(() => useSetup(adminArgs(store, generateWith)));
  await act(() => second.result.current.reload());
  await waitFor(async () => expect(Object.keys(await items(store))).toContain(dropped));
  expect(generateWith.mock.calls.length).toBeLessThanOrEqual(1);
  expect(Object.keys(await items(store)).length).toBe(Object.keys(doc.items).length);
});

test('a cached pick whose options changed is ignored and asked again', async () => {
  const store = memoryCollections();
  const { loadGraph } = await import('../model/graph-load');
  const { factsHash } = await import('./ai');
  const hash = factsHash(await loadGraph(owox()));
  await store.collections('suggestions').put('current', { inputHash: hash, at: 'x', items: { 'goal.metric#00000000': 'not-an-option' } });
  const generateWith = vi.fn(async () => ({ pick: 0 }));
  const { result } = renderHook(() => useSetup(adminArgs(store, generateWith)));
  await act(() => result.current.reload());
  await waitFor(() => expect(generateWith).toHaveBeenCalled());
  expect(result.current.props.rows.find((r) => r.id === 'goal.metric')!.options.some((o) => o.id === 'not-an-option')).toBe(false);
});

test('a member cannot stage or save', async () => {
  const store = memoryCollections();
  const onModel = vi.fn();
  const { result } = renderHook(() => useSetup(adminArgs(store, async () => ({ pick: 0 }), { isAdmin: false, onModel })));
  await act(() => result.current.reload());
  onModel.mockClear();
  const row = result.current.props.rows.find((r) => r.id === 'goal.metric')!;
  await act(async () => { result.current.props.onPick('goal.metric', row.options[0]!.id); result.current.props.onSave(); });
  expect(result.current.props.dirty).toBe(0);
  expect(onModel).not.toHaveBeenCalled();
  expect((await loadSetup(store)).settings.updatedAt).toBeNull();
});

test('a reload does not wait for the AI', async () => {
  const store = memoryCollections();
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const generateWith = vi.fn(async () => { await gate; return { pick: 0 }; });
  const { result } = renderHook(() => useSetup(adminArgs(store, generateWith)));
  await act(() => result.current.reload());
  expect(result.current.props.loading).toBe(false);
  release();
});

test('an older AI run settling after a reload does not clear the newer run\'s pending rows', async () => {
  const store = memoryCollections();
  const gate = () => { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r; }); return { promise, resolve }; };
  const gates = [gate(), gate()];
  let phase = 0;
  const generateWith = vi.fn(async () => { await gates[phase]!.promise; return { pick: 0 }; });
  const { result } = renderHook(() => useSetup(adminArgs(store, generateWith)));
  await act(() => result.current.reload());
  await waitFor(() => expect(result.current.props.rows.some((r) => r.aiPending)).toBe(true));
  phase = 1;
  await act(() => result.current.reload());
  await waitFor(() => expect(result.current.props.rows.some((r) => r.aiPending)).toBe(true));
  await act(async () => { gates[0]!.resolve(); await Promise.resolve(); });
  await new Promise((r) => setTimeout(r, 20));
  expect(result.current.props.rows.some((r) => r.aiPending)).toBe(true);
  gates[1]!.resolve();
  await waitFor(() => expect(result.current.props.rows.every((r) => !r.aiPending)).toBe(true));
});

test('picks stage in order, a re-pick keeps its place, and null removes it; Discard clears', async () => {
  const store = memoryCollections();
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null })));
  await act(() => result.current.reload());
  const opts = result.current.props.rows.find((r) => r.id === 'goal.metric')!.options;
  await act(async () => result.current.props.onPick('goal.metric', opts[0]!.id));
  await act(async () => result.current.props.onPick('goal.date', recOf(result, 'goal.date')));
  expect(Object.keys(result.current.props.picked)).toEqual(['goal.metric', 'goal.date']);
  await act(async () => result.current.props.onPick('goal.metric', opts.at(-1)!.id));
  expect(Object.keys(result.current.props.picked)).toEqual(['goal.metric', 'goal.date']);
  expect(result.current.props.dirty).toBe(2);
  await act(async () => result.current.props.onPick('goal.date', null));
  expect(result.current.props.dirty).toBe(1);
  await act(async () => result.current.props.onDiscard());
  expect(result.current.props.dirty).toBe(0);
  expect((await loadSetup(store)).settings.updatedAt).toBeNull();
});

test('two staged choices land in one Save, with one write', async () => {
  const store = memoryCollections();
  const put = vi.fn();
  const orig = store.collections.bind(store);
  store.collections = ((name: string) => { const c = orig(name as never) as { put: (...a: unknown[]) => unknown }; if (name !== 'settings') return c; const p = c.put.bind(c); return { ...c, put: (...a: unknown[]) => { put(); return p(...a); } }; }) as never;
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null })));
  await act(() => result.current.reload());
  await act(async () => { result.current.props.onPick('goal.metric', recOf(result, 'goal.metric')); });
  await act(async () => { result.current.props.onPick('goal.date', recOf(result, 'goal.date')); });
  expect(put).not.toHaveBeenCalled();
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.settings?.goal?.dateField).toBe('date'));
  expect(result.current.settings!.goal!.measure.field).toBe('revenue');
  expect(result.current.props.message).toBeNull();
  expect((await loadSetup(store)).settings.goal?.dateField).toBe('date');
  expect(put).toHaveBeenCalledTimes(1);
});

test('Save runs a staged append after the settings write, and Save with nothing staged does nothing', async () => {
  const store = memoryCollections();
  const source = owox();
  const updateDescription = vi.fn(async () => {});
  source.project.updateDescription = updateDescription;
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  await act(async () => result.current.props.onSave());
  expect(updateDescription).not.toHaveBeenCalled();
  await act(async () => result.current.props.onPick('goal.metric', recOf(result, 'goal.metric')));
  const desc = result.current.props.rows.find((r) => r.id === 'goal.description')!;
  expect(desc.options[0]!.action.kind).toBe('append');
  await act(async () => result.current.props.onPick('goal.description', desc.options[0]!.id));
  expect(result.current.props.dirty).toBe(2);
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect(updateDescription).toHaveBeenCalledTimes(1);
  expect(String((updateDescription.mock.calls[0] as unknown[])[0])).toContain('Orders · revenue');
  expect((await loadSetup(store)).settings.goal?.measure.field).toBe('revenue');
});

const twoMartsPlan = () => twoMarts();

test('an append picked before the metric changes is written with the final metric', async () => {
  const store = memoryCollections();
  const source = twoMarts();
  const updateDescription = vi.fn(async (_: string) => {});
  source.project.updateDescription = updateDescription;
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  const metric = result.current.props.rows.find((r) => r.id === 'goal.metric')!;
  const [first, second] = metric.options.filter((o) => o.id.startsWith('field:')).map((o) => o.id);
  await act(async () => result.current.props.onPick('goal.metric', first!));
  const desc = () => result.current.props.rows.find((r) => r.id === 'goal.description')!;
  await act(async () => result.current.props.onPick('goal.description', desc().options[0]!.id));
  await act(async () => result.current.props.onPick('goal.metric', second!));
  expect(Object.keys(result.current.props.picked)).toEqual(['goal.metric', 'goal.description']);
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(updateDescription).toHaveBeenCalled());
  const field = second!.split(':')[2]!;
  expect(updateDescription.mock.calls[0]![0]).toContain(`field=${field}`);
  expect(updateDescription.mock.calls[0]![0]).not.toContain(`field=${first!.split(':')[2]}`);
});

test('re-picking the metric keeps a plan picked after it', async () => {
  const store = memoryCollections();
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: twoMartsPlan() })));
  await act(() => result.current.reload());
  const metric = result.current.props.rows.find((r) => r.id === 'goal.metric')!;
  const orders = metric.options.filter((o) => o.id.startsWith('field:orders:')).map((o) => o.id);
  await act(async () => result.current.props.onPick('goal.metric', orders[0]!));
  const plan = result.current.props.rows.find((r) => r.id === 'goal.plan')!.options.find((o) => o.id === 'field:orders:revenue_plan')!;
  await act(async () => result.current.props.onPick('goal.plan', plan.id));
  await act(async () => result.current.props.onPick('goal.metric', orders.at(-1)!));
  expect(result.current.props.picked['goal.plan']).toBe(plan.id);
  expect(result.current.props.rows.find((r) => r.id === 'goal.plan')!.state).toBe('done');
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect(result.current.settings!.goal!.plan?.measure.field).toBe('revenue_plan');
});

test('a stale pick is dropped from the visible picks and the save', async () => {
  const store = memoryCollections();
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: twoMarts() })));
  await act(() => result.current.reload());
  const metric = result.current.props.rows.find((r) => r.id === 'goal.metric')!;
  await act(async () => result.current.props.onPick('goal.metric', metric.options.find((o) => o.id === 'field:orders:revenue')!.id));
  // the date row's options are the goal Data Mart's: moving the goal to Ads makes an Orders date option stale
  const date = result.current.props.rows.find((r) => r.id === 'goal.date')!;
  await act(async () => result.current.props.onPick('goal.date', date.options[0]!.id));
  expect(result.current.props.picked['goal.date']).toBe(date.options[0]!.id);
  await act(async () => result.current.props.onPick('goal.metric', 'field:ads:cost'));
  expect(result.current.props.picked).toEqual({ 'goal.metric': 'field:ads:cost' });
  expect(result.current.props.dirty).toBe(1);
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect(result.current.settings!.goal).toMatchObject({ martId: 'ads', measure: { field: 'cost' } });
  expect(result.current.settings!.goal!.dateField).not.toBe('date');
});

test('an unpicked row follows the newly picked Data Mart; a picked row keeps the options its pick ran against', async () => {
  const store = memoryCollections();
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: twoMarts() })));
  await act(() => result.current.reload());
  const plan = () => result.current.props.rows.find((r) => r.id === 'goal.plan')!;
  await act(async () => result.current.props.onPick('goal.metric', 'field:orders:revenue'));
  expect(plan().options.find((o) => o.recommended)!.id).toBe('field:orders:revenue_plan');
  expect(result.current.props.optionRows!['goal.plan']).toBeUndefined();
  await act(async () => result.current.props.onPick('goal.metric', 'field:ads:cost'));
  expect(plan().options.find((o) => o.recommended)!.id).toBe('field:ads:budget_target');
  // the metric row itself keeps what it was picked from
  expect(result.current.props.optionRows!['goal.metric']!.options.some((o) => o.id === 'field:ads:cost')).toBe(true);
});

test('a re-pick resolves against the row its first pick ran on, so Add switches straight to Skip', async () => {
  const store = memoryCollections();
  const { saveSetup } = await import('../store/settings');
  const { EMPTY_SETUP } = await import('../store/settings');
  const ref = (path: string, field: string) => `{{ref path="${path}" field="${field}"}}`;
  const source = fakeOwox({
    projectDescription: 'We sell shoes', contexts: [],
    marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }, { id: 'customers', title: 'Customers', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
    details: {
      orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'cust_ltv', type: 'FLOAT', isPrimaryKey: false, calculated: { formula: `AVG(${ref('customers', 'ltv')})`, level: 'metric' } }] as never },
      customers: { id: 'customers', title: 'Customers', fields: [{ name: 'customer_id', type: 'STRING', isPrimaryKey: true }, { name: 'created_at', type: 'DATE', isPrimaryKey: false }, { name: 'ltv', type: 'NUMERIC', isPrimaryKey: false }] },
    },
    blendables: { orders: { availableSources: [{ aliasPath: 'customers', dataMartId: 'customers', title: 'Customers', isAccessibleForReporting: true }], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] }, customers: { availableSources: [], mainUniqueCountKeyFields: ['customer_id'], blendedFields: [] } },
    rows: () => [],
  });
  const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null };
  await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, goal }, 'Ann', new Date());
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  const pair = result.current.props.rows.find((r) => r.block === 'ratios')!;
  await act(async () => result.current.props.onPick(pair.id, 'ratio:add'));
  expect(result.current.props.picked[pair.id]).toBe('ratio:add');
  expect(result.current.props.optionRows![pair.id]!.options.map((o) => o.id)).toEqual(['ratio:add', 'ratio:skip']);
  await act(async () => result.current.props.onPick(pair.id, 'ratio:skip'));
  expect(result.current.props.picked[pair.id]).toBe('ratio:skip');
  expect(result.current.props.dirty).toBe(1);
});

test('a partial failure keeps the append staged and drops the written settings pick', async () => {
  const store = memoryCollections();
  const source = owox();
  source.project.updateDescription = vi.fn(async () => { throw new Error('boom'); });
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  await act(async () => result.current.props.onPick('goal.metric', recOf(result, 'goal.metric')));
  const desc = result.current.props.rows.find((r) => r.id === 'goal.description')!;
  await act(async () => result.current.props.onPick('goal.description', desc.options[0]!.id));
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.message).toMatch(/boom/));
  await waitFor(() => expect(result.current.props.saving).toBe(false));
  expect(Object.keys(result.current.props.picked)).toEqual(['goal.description']);
  expect((await loadSetup(store)).settings.goal?.measure.field).toBe('revenue');
});

/** Orders and Ads; the saved goal is Orders · revenue with no date. */
const overrideCase = async () => {
  const store = memoryCollections();
  const { saveSetup, EMPTY_SETUP } = await import('../store/settings');
  const source = fakeOwox({
    projectDescription: 'We sell shoes', contexts: [],
    marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }, { id: 'ads', title: 'Ads', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
    details: {
      orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'shipped', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'items', type: 'NUMERIC', isPrimaryKey: false }] },
      ads: { id: 'ads', title: 'Ads', fields: [{ name: 'ad_id', type: 'STRING', isPrimaryKey: true }, { name: 'created', type: 'DATE', isPrimaryKey: false }, { name: 'cost', type: 'NUMERIC', isPrimaryKey: false }] },
    },
    blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] }, ads: { availableSources: [], mainUniqueCountKeyFields: ['ad_id'], blendedFields: [] } },
    rows: () => [],
  });
  const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: null, kind: 'flow' as const, alias: 'revenue', plan: null };
  await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, goal }, 'Ann', new Date());
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  return { store, result };
};
const NOTICE = 'A later choice replaced your choice for Critical Number Date.';
/** Picks the date on Orders, then the metric on Ads, which moves the date to Ads' own and so overrides the date pick. */
const overrideDate = async () => {
  const c = await overrideCase();
  await act(async () => c.result.current.props.onPick('goal.date', 'field:orders:shipped'));
  expect(c.result.current.props.picked).toEqual({ 'goal.date': 'field:orders:shipped' });
  await act(async () => c.result.current.props.onPick('goal.metric', 'field:ads:cost'));
  await waitFor(() => expect(c.result.current.props.picked).toEqual({ 'goal.metric': 'field:ads:cost' }));
  expect(c.result.current.props.notice).toBe(NOTICE);
  return c;
};

test('a pick a later pick undoes is dropped, named in a notice, and the derived value shows as set by the choice above', async () => {
  const { result } = await overrideDate();
  expect(result.current.props.dirty).toBe(1);
  render(<SetupTab {...result.current.props} />);
  expect(screen.getByText(NOTICE)).toBeInTheDocument();
  expect(screen.getByText('Set by your choice above')).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: /Ads · created/ })).toBeChecked();
  expect(screen.queryByRole('radio', { name: /Orders · shipped/ })).toBeNull();
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect(result.current.settings!.goal).toMatchObject({ martId: 'ads', dateField: 'created' });
  // a successful Save clears the notice
  expect(result.current.props.notice).toBeNull();
});

test('a pick that also resets another row is not overridden when that row is answered after it', async () => {
  const { result } = await overrideCase();
  await act(async () => result.current.props.onPick('goal.metric', 'field:ads:cost'));
  await act(async () => result.current.props.onPick('goal.aggregation', 'agg:MAX:level'));
  expect(result.current.props.picked).toEqual({ 'goal.metric': 'field:ads:cost', 'goal.aggregation': 'agg:MAX:level' });
  expect(result.current.props.dirty).toBe(2);
  expect(result.current.props.notice).toBeNull();
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect(result.current.settings!.goal).toMatchObject({ martId: 'ads', measure: { field: 'cost', fn: 'MAX' }, kind: 'level' });
});

test('the override notice clears on the next pick', async () => {
  const { result } = await overrideDate();
  await act(async () => result.current.props.onPick('goal.aggregation', 'agg:MAX:level'));
  expect(result.current.props.notice).toBeNull();
  expect(result.current.props.dirty).toBe(2);
});

test('the override notice clears on Discard', async () => {
  const { result } = await overrideDate();
  await act(async () => result.current.props.onDiscard());
  expect(result.current.props.notice).toBeNull();
  expect(result.current.props.dirty).toBe(0);
});

test('the override notice clears on reload and is not raised again by the replay', async () => {
  const { result } = await overrideDate();
  await act(() => result.current.reload());
  expect(result.current.props.notice).toBeNull();
  expect(result.current.props.picked).toEqual({ 'goal.metric': 'field:ads:cost' });
});

test('a pick whose row a later pick removes from its options is dropped and named', async () => {
  const { result } = await overrideCase();
  await act(async () => result.current.props.onPick('goal.metric', 'field:ads:cost'));
  await act(async () => result.current.props.onPick('goal.date', 'field:ads:created'));
  expect(result.current.props.dirty).toBe(2);
  await act(async () => result.current.props.onPick('goal.metric', 'field:orders:items'));
  await waitFor(() => expect(result.current.props.picked).toEqual({ 'goal.metric': 'field:orders:items' }));
  expect(result.current.props.notice).toBe(NOTICE);
});

/** One Data Mart, Orders, with revenue, items and discount; the saved goal is Orders · revenue. */
const classCase = async (over: Record<string, unknown> = {}) => {
  const store = memoryCollections();
  const { saveSetup, EMPTY_SETUP } = await import('../store/settings');
  const source = fakeOwox({
    projectDescription: 'We sell shoes', contexts: [],
    marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
    details: { orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'items', type: 'NUMERIC', isPrimaryKey: false }, { name: 'discount', type: 'NUMERIC', isPrimaryKey: false }] } },
    blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] } },
    rows: () => [],
  });
  const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null };
  await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, goal, ...over }, 'Ann', new Date());
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  return { store, result };
};

test('picking the goal field already in the draft keeps its aggregation', async () => {
  const { result } = renderHook(() => useSetup(adminArgs(memoryCollections(), vi.fn() as never, { generateWith: null })));
  await act(() => result.current.reload());
  await act(async () => result.current.props.onPick('goal.aggregation', 'agg:MAX:level'));
  await act(async () => result.current.props.onPick('goal.metric', recOf(result, 'goal.metric')));
  expect(result.current.props.picked).toEqual({ 'goal.aggregation': 'agg:MAX:level', 'goal.metric': 'field:orders:revenue' });
  expect(result.current.props.dirty).toBe(2);
  expect(result.current.props.notice).toBeNull();
  expect(result.current.props.rows.find((r) => r.id === 'goal.aggregation')!.current).toBe('Maximum, a level on a day');
});

test('a row that only exists in the draft and is already done does not count as unset', async () => {
  const store = memoryCollections();
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null })));
  await act(() => result.current.reload());
  const before = new Set(result.current.props.rows.map((r) => r.id));
  await act(async () => result.current.props.onPick('goal.metric', recOf(result, 'goal.metric')));
  const fresh = result.current.props.rows.filter((r) => !before.has(r.id) && r.state === 'done');
  expect(fresh.length).toBeGreaterThan(0);
  for (const r of fresh) expect(result.current.props.savedOpen.has(r.id), r.id).toBe(false);
  for (const r of result.current.props.rows.filter((r) => !before.has(r.id) && r.state !== 'done')) expect(result.current.props.savedOpen.has(r.id), r.id).toBe(true);
});

test('picking the saved threshold is not a change, and a successful Save counts', async () => {
  const store = memoryCollections();
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null })));
  await act(() => result.current.reload());
  const { saveSetup, loadSetup } = await import('../store/settings');
  const base = (await loadSetup(store)).settings;
  await saveSetup(store, base, { ...base, thresholdPct: 20 }, 'Ann', new Date('2026-11-14T09:05:00Z'));
  await act(() => result.current.reload());
  const row = result.current.props.rows.find((r) => r.id === 'threshold')!;
  expect(row).toMatchObject({ state: 'done', current: '20%' });
  await act(async () => result.current.props.onPick('threshold', 'threshold:20'));
  expect(result.current.props.dirty).toBe(0);
  await act(async () => result.current.props.onPick('threshold', 'threshold:10'));
  expect(result.current.props.dirty).toBe(1);
  const before = result.current.props.saveCount ?? 0;
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect(result.current.props.saveCount).toBe(before + 1);
});

describe('Not needed can be changed back', () => {
  const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null };
  const saved = async (dismissed: string[]) => {
    const store = memoryCollections();
    const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: twoMarts() })));
    await act(() => result.current.reload());
    const { saveSetup, loadSetup } = await import('../store/settings');
    const base = (await loadSetup(store)).settings;
    await saveSetup(store, base, { ...base, goal, dismissed }, 'Ann', new Date('2026-11-14T09:05:00Z'));
    await act(() => result.current.reload());
    return { store, result, loadSetup };
  };
  const find = (result: Awaited<ReturnType<typeof saved>>['result'], id: string) => result.current.props.rows.find((r) => r.id === id)!;

  test('a saved dismissal is done and flagged; Not set stages an undismiss, the bar moves back and Save writes dismissed without the id', async () => {
    const { store, result, loadSetup } = await saved(['goal.description']);
    expect(find(result, 'goal.description')).toMatchObject({ state: 'done', current: 'Not needed', dismissed: true });
    const done = () => result.current.props.rows.filter((r) => r.state === 'done').length;
    const before = done();
    await act(async () => result.current.props.onPick('goal.description', 'undismiss'));
    expect(result.current.props.dirty).toBe(1);
    expect(find(result, 'goal.description').state).toBe('open');
    expect(done()).toBe(before - 1);
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    expect((await loadSetup(store)).settings.dismissed).not.toContain('goal.description');
  });

  test('picking a real option on a dismissed plan row removes the id', async () => {
    const { store, result, loadSetup } = await saved(['goal.plan']);
    const plan = find(result, 'goal.plan');
    expect(plan).toMatchObject({ state: 'done', dismissed: true });
    const opt = plan.options.find((o) => o.id.startsWith('field:'))!;
    await act(async () => result.current.props.onPick('goal.plan', opt.id));
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    const s = (await loadSetup(store)).settings;
    expect(s.dismissed).not.toContain('goal.plan');
    expect(s.goal!.plan).not.toBeNull();
  });
});

test('a skipped ratio staged to Add saves the ratio and loses its dismissal', async () => {
  const store = memoryCollections();
  const { saveSetup, loadSetup, EMPTY_SETUP } = await import('../store/settings');
  const ref = (path: string, field: string) => `{{ref path="${path}" field="${field}"}}`;
  const source = fakeOwox({
    projectDescription: 'We sell shoes', contexts: [],
    marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }, { id: 'customers', title: 'Customers', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
    details: {
      orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'cust_ltv', type: 'FLOAT', isPrimaryKey: false, calculated: { formula: `AVG(${ref('customers', 'ltv')})`, level: 'metric' } }] as never },
      customers: { id: 'customers', title: 'Customers', fields: [{ name: 'customer_id', type: 'STRING', isPrimaryKey: true }, { name: 'created_at', type: 'DATE', isPrimaryKey: false }, { name: 'ltv', type: 'NUMERIC', isPrimaryKey: false }] },
    },
    blendables: { orders: { availableSources: [{ aliasPath: 'customers', dataMartId: 'customers', title: 'Customers', isAccessibleForReporting: true }], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] }, customers: { availableSources: [], mainUniqueCountKeyFields: ['customer_id'], blendedFields: [] } },
    rows: () => [],
  });
  const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null };
  await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, goal }, 'Ann', new Date());
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  const id = result.current.props.rows.find((r) => r.block === 'ratios')!.id;
  const base = (await loadSetup(store)).settings;
  await saveSetup(store, base, { ...base, dismissed: [id] }, 'Ann', new Date());
  await act(() => result.current.reload());
  const skipped = result.current.props.rows.find((r) => r.id === id)!;
  expect(skipped).toMatchObject({ state: 'done', current: 'Skipped', dismissed: true });
  await act(async () => result.current.props.onPick(id, 'ratio:add'));
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  const s = (await loadSetup(store)).settings;
  expect(s.dismissed).not.toContain(id);
  expect(s.ratios.map((r) => r.id)).toEqual([id]);
});

test('Contexts That Move the Needle: a checkbox pick saves the checked ids, all checked saves null, and hidden contexts lose their rows', async () => {
  const { saveSetup, EMPTY_SETUP } = await import('../store/settings');
  const mart = { status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' };
  const source = fakeOwox({
    projectDescription: null, contexts: [{ id: 'c:1.a', name: 'Sales' }, { id: 'c-2', name: 'Marketing' }] as never,
    marts: [{ id: 'orders', title: 'Orders', ...mart }],
    details: { orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }] } },
    blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] } },
    rows: () => [],
  });
  const store = memoryCollections();
  await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, goal: { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null } }, 'Ann', new Date());
  const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
  await act(() => result.current.reload());
  const rows = () => result.current.props.rows;
  expect(rows().some((r) => r.id.startsWith('team:c:1.a'))).toBe(true);
  expect(rows().find((r) => r.id === 'teams.exist')!.multi!.checked).toEqual(['c:1.a', 'c-2']);
  await act(async () => result.current.props.onPick('teams.exist', `set:${JSON.stringify(['c-2'])}`));
  expect(rows().some((r) => r.id.startsWith('team:c:1.a'))).toBe(false);
  expect(result.current.props.dirty).toBe(1);
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect((await loadSetup(store)).settings.needleContexts).toEqual(['c-2']);
  // checking back every context is the saved-null state: a pick that saves null
  await act(async () => result.current.props.onPick('teams.exist', `set:${JSON.stringify(['c:1.a', 'c-2'])}`));
  await act(async () => result.current.props.onSave());
  await waitFor(() => expect(result.current.props.dirty).toBe(0));
  expect((await loadSetup(store)).settings.needleContexts).toBeNull();
});

describe('refresh', () => {
  const ref = (path: string, field: string) => `{{ref path="${path}" field="${field}"}}`;
  const mart = (id: string, title: string) => ({ id, title, status: 'PUBLISHED' as const, description: null, contexts: [], modifiedAt: '' });
  const scene = async () => {
    const store = memoryCollections();
    const { saveSetup, EMPTY_SETUP } = await import('../store/settings');
    const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null };
    await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, goal }, 'Ann', new Date());
    const data = {
      projectDescription: 'We sell shoes', contexts: [],
      marts: [mart('orders', 'Orders'), mart('customers', 'Customers')],
      details: {
        orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'cust_ltv', type: 'FLOAT', isPrimaryKey: false, calculated: { formula: `AVG(${ref('customers', 'ltv')})`, level: 'metric' } }] as never },
        customers: { id: 'customers', title: 'Customers', fields: [{ name: 'customer_id', type: 'STRING', isPrimaryKey: true }, { name: 'created_at', type: 'DATE', isPrimaryKey: false }, { name: 'ltv', type: 'NUMERIC', isPrimaryKey: false }] },
      },
      blendables: { orders: { availableSources: [{ aliasPath: 'customers', dataMartId: 'customers', title: 'Customers', isAccessibleForReporting: true }], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] }, customers: { availableSources: [], mainUniqueCountKeyFields: ['customer_id'], blendedFields: [] } },
      rows: () => [],
    };
    const source = fakeOwox(data as never);
    const { result } = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: source })));
    await act(() => result.current.reload());
    return { data, source, result };
  };

  test('a failed refresh, then a successful one, leaves no message', async () => {
    const { source, result } = await scene();
    const get = source.project.getSettings;
    source.project.getSettings = async () => { throw new Error('offline'); };
    await act(async () => result.current.props.onRefresh());
    await waitFor(() => expect(result.current.props.message).toMatch(/^Couldn't load setup/));
    source.project.getSettings = get;
    await act(async () => result.current.props.onRefresh());
    await waitFor(() => expect(result.current.props.message).toBeNull());
  });

  test('a refresh that drops a staged choice that no longer applies says so', async () => {
    const { data, result } = await scene();
    const pair = result.current.props.rows.find((r) => r.block === 'ratios')!;
    await act(async () => result.current.props.onPick(pair.id, 'ratio:add'));
    expect(result.current.props.dirty).toBe(1);
    const fields = data.details.orders.fields as unknown as { name: string }[];
    data.details.orders.fields = fields.filter((f) => f.name !== 'cust_ltv') as never;
    await act(async () => result.current.props.onRefresh());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    expect(result.current.props.notice).toBe(`Refresh removed an unsaved choice that no longer applies: ${pair.title}.`);
  });
});

describe('value flow', () => {
  const seed = async (store: ReturnType<typeof memoryCollections>) => {
    const { saveSetup, EMPTY_SETUP } = await import('../store/settings');
    const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue', plan: null };
    await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, goal }, 'Ann', new Date());
  };
  const start = async (store: ReturnType<typeof memoryCollections>, over: Record<string, unknown> = {}) => {
    const hook = renderHook(() => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, ...over })));
    await act(() => hook.result.current.reload());
    return hook;
  };
  const rename = (r: { current: ReturnType<typeof useSetup> }) => {
    const d = r.current.valueFlow!.draft;
    return { ...d, flow: { ...d.flow, classes: d.flow.classes.map((c, i) => (i === 0 ? { ...c, name: 'Spend' } : c)) } };
  };
  const counting = (inner: ReturnType<typeof memoryCollections>) => {
    const puts: string[] = [];
    const store = { collections: <T,>(name: string) => { const c = inner.collections<T>(name); return { get: c.get.bind(c), put: (id: string, doc: T, o?: { parentId?: string }) => { puts.push(name); return c.put(id, doc, o); } }; } };
    return { store: store as ReturnType<typeof memoryCollections>, puts };
  };

  test('a project without flow shows a proposal; dirty counts it only after open()', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    expect(result.current.valueFlow!.saved).toBeNull();
    expect(result.current.valueFlow!.draft.flow.classes.length).toBeGreaterThan(0);
    expect(result.current.props.dirty).toBe(0);
    await act(async () => result.current.valueFlow!.open());
    expect(result.current.props.dirty).toBeGreaterThan(0);
  });

  test('a saved flow without the goal class gets it at load, and opening the tab changes nothing to save', async () => {
    const { saveSetup, EMPTY_SETUP } = await import('../store/settings');
    const store = memoryCollections(); await seed(store);
    const stored = (await loadSetup(store)).settings;
    await saveSetup(store, stored, { ...stored, flow: { classes: [], links: [] } }, 'Ann', new Date());
    const { result } = await start(store);
    expect(result.current.valueFlow!.draft.flow.classes.map((c) => c.entityMartId)).toEqual(['orders']);
    expect(result.current.valueFlow!.saved!.classes.map((c) => c.entityMartId)).toEqual(['orders']);
    await act(async () => result.current.valueFlow!.open());
    expect(result.current.props.dirty).toBe(0);
    // nothing is written until a real save
    expect((await loadSetup(store)).settings.flow).toEqual({ classes: [], links: [] });
    void EMPTY_SETUP;
  });

  test('a staged draft without the goal class gets it after a Refresh, and that is no change', async () => {
    const { saveSetup } = await import('../store/settings');
    const store = memoryCollections(); await seed(store);
    const stored = (await loadSetup(store)).settings;
    await saveSetup(store, stored, { ...stored, flow: { classes: [], links: [] } }, 'Ann', new Date());
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.edit({ flow: { classes: [], links: [] } }));
    await act(() => result.current.reload());
    expect(result.current.valueFlow!.draft.flow.classes.map((c) => c.entityMartId)).toEqual(['orders']);
    expect(result.current.props.dirty).toBe(0);
  });

  const withQuality = (quality: (ids: string[]) => unknown) => fakeOwox({
    projectDescription: 'We sell shoes', contexts: [],
    marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
    details: { orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }] } },
    blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] } },
    quality, rows: () => [],
  });
  const asked = (o: { calls: { path: string }[] }) => o.calls.filter((c) => c.path === '/api/data-marts/data-quality/summaries').length;

  test('the quality summaries load when the tab opens, once, and again on Refresh', async () => {
    const store = memoryCollections(); await seed(store);
    const o = withQuality((ids) => ({ items: ids.map((id) => ({ dataMartId: id, summary: { state: 'PASSED', totalChecks: 2, passedChecks: 2 } })) }));
    const { result } = await start(store, { owox: o });
    // a page that does not show the Funnel tab asks for nothing
    expect(asked(o)).toBe(0);
    await act(async () => { result.current.valueFlow!.open(); });
    await waitFor(() => expect(result.current.valueFlow!.quality?.get('orders')?.state).toBe('PASSED'));
    expect(asked(o)).toBe(1);
    await act(async () => { result.current.valueFlow!.open(); });
    expect(asked(o)).toBe(1);
    await act(() => result.current.reload(true));
    await waitFor(() => expect(asked(o)).toBe(2));
  });

  test('a refused quality call leaves the icons out and breaks nothing', async () => {
    const store = memoryCollections(); await seed(store);
    const o = withQuality(() => { throw new Error('403'); });
    const { result } = await start(store, { owox: o });
    await act(async () => { result.current.valueFlow!.open(); });
    await waitFor(() => expect(asked(o)).toBe(1));
    expect(result.current.valueFlow!.quality).toBeNull();
    expect(result.current.valueFlow!.draft.flow.classes.length).toBeGreaterThan(0);
    expect(result.current.props.message).toBeNull();
  });

  test('a host without postJson makes no quality call at all', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => { result.current.valueFlow!.open(); });
    expect(result.current.valueFlow!.quality).toBeNull();
  });

  test('a class shows its Data Mart title, and that alone is not an unsaved change', async () => {
    const { saveSetup, EMPTY_SETUP } = await import('../store/settings');
    const store = memoryCollections(); await seed(store);
    const first = await start(store);
    await act(async () => first.result.current.valueFlow!.open());
    await act(async () => first.result.current.props.onSave());
    await waitFor(() => expect(first.result.current.props.dirty).toBe(0));
    // saved earlier under a custom name
    const stored = (await loadSetup(store)).settings;
    await saveSetup(store, stored, { ...stored, flow: { ...stored.flow!, classes: stored.flow!.classes.map((c) => ({ ...c, name: 'Old name' })) } }, 'Ann', new Date());
    const { result } = await start(store);
    const names = (f: { classes: { name: string }[] }) => f.classes.map((c) => c.name);
    expect(names(result.current.valueFlow!.draft.flow)).toContain('Orders');
    expect(names(result.current.valueFlow!.draft.flow)).not.toContain('Old name');
    expect(names(result.current.valueFlow!.saved!)).not.toContain('Old name');
    expect(names(result.current.settings!.flow!)).not.toContain('Old name');
    await act(async () => result.current.valueFlow!.open());
    expect(result.current.props.dirty).toBe(0);
    // a real edit counts alone, and the next save stores the corrected names
    const d = result.current.valueFlow!.draft;
    await act(async () => result.current.valueFlow!.edit({ ...d, flow: { ...d.flow, classes: d.flow.classes.map((c, i) => (i === 0 ? { ...c, dimensions: ['x'] } : c)) } }));
    expect(result.current.props.dirty).toBe(1);
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    expect(names((await loadSetup(store)).settings.flow!)).not.toContain('Old name');
  });

  test('a Refresh after a Data Mart rename retitles a staged draft, with no new change', async () => {
    const store = memoryCollections(); await seed(store);
    const titled = (title: string) => fakeOwox({
      projectDescription: 'We sell shoes', contexts: [],
      marts: [{ id: 'orders', title, status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
      details: { orders: { id: 'orders', title, fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'refunds', type: 'NUMERIC', isPrimaryKey: false }] } },
      blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] } },
      rows: () => [],
    });
    const { result, rerender } = renderHook(({ o }) => useSetup(adminArgs(store, vi.fn() as never, { generateWith: null, owox: o })), { initialProps: { o: titled('Orders') } });
    await act(() => result.current.reload());
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    const d = result.current.valueFlow!.draft;
    await act(async () => result.current.valueFlow!.edit({ ...d, flow: { ...d.flow, classes: d.flow.classes.map((c, i) => (i === 0 ? { ...c, dimensions: ['x'] } : c)) } }));
    expect(result.current.props.dirty).toBe(1);
    rerender({ o: titled('Orders v2') });
    await act(() => result.current.reload(true));
    expect(result.current.valueFlow!.draft.flow.classes[0]!.name).toBe('Orders v2');
    expect(result.current.valueFlow!.draft.flow.classes[0]!.dimensions).toEqual(['x']);
    expect(result.current.props.dirty).toBe(1);
  });

  test('a flow edit counts in dirty and Discard drops it', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    expect(result.current.valueFlow!.saved).not.toBeNull();
    await act(async () => result.current.valueFlow!.edit(rename(result)));
    expect(result.current.props.dirty).toBe(1);
    expect(result.current.valueFlow!.draft.flow.classes[0]!.name).toBe('Spend');
    await act(async () => result.current.props.onDiscard());
    expect(result.current.props.dirty).toBe(0);
    expect(result.current.valueFlow!.draft.flow.classes[0]!.name).not.toBe('Spend');
  });

  test('Save writes flow and its write-back with Setup picks in one put', async () => {
    const { store, puts } = counting(memoryCollections()); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    const row = result.current.props.rows.find((r) => r.dismissable)!;
    await act(async () => result.current.props.onPick(row.id, 'dismiss'));
    expect(result.current.props.dirty).toBeGreaterThan(1);
    puts.length = 0;
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    expect(puts.filter((n) => n === 'settings')).toHaveLength(1);
    const { settings } = await loadSetup(store);
    expect(settings.flow?.classes.length).toBeGreaterThan(0);
    expect(settings.dismissed).toContain(row.id);
  });

  test('a flow-only edit saves with no Setup picks', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    await act(async () => result.current.valueFlow!.edit(rename(result)));
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    expect((await loadSetup(store)).settings.flow?.classes[0]!.name).toBe('Spend');
  });

  const withRefunds = (r: { current: ReturnType<typeof useSetup> }, plan: unknown = null) => {
    const d = r.current.valueFlow!.draft;
    const cls = d.flow.classes.find((c) => c.entityMartId === 'orders')!;
    const refunds = { ...cls.metrics[0]!, id: 'orders:refunds:SUM', name: 'Refunds', plan: plan as never, fact: { ...cls.metrics[0]!.fact, measure: { field: 'refunds', fn: 'SUM' as const }, alias: 'Refunds' } };
    return { ...d, flow: { ...d.flow, classes: d.flow.classes.map((c) => (c === cls ? { ...c, metrics: [...c.metrics, refunds] } : c)) } };
  };
  const refundsPlan = { martId: 'orders', measure: { field: 'refunds', fn: 'SUM' as const }, dateField: 'date', shape: 'daily' as const };
  const dated = () => fakeOwox({
    projectDescription: 'We sell shoes', contexts: [],
    marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }],
    details: { orders: { id: 'orders', title: 'Orders', fields: [{ name: 'order_id', type: 'STRING', isPrimaryKey: true }, { name: 'date', type: 'DATE', isPrimaryKey: false }, { name: 'shipped', type: 'DATE', isPrimaryKey: false }, { name: 'revenue', type: 'NUMERIC', isPrimaryKey: false }, { name: 'revenue_plan', type: 'NUMERIC', isPrimaryKey: false }, { name: 'refunds', type: 'NUMERIC', isPrimaryKey: false }] } },
    blendables: { orders: { availableSources: [], mainUniqueCountKeyFields: ['order_id'], blendedFields: [] } },
    rows: () => [],
  });
  const rowOf = (r: { current: ReturnType<typeof useSetup> }, id: string) => r.current.props.rows.find((x) => x.id === id)!;
  const saveFlow = async (r: { current: ReturnType<typeof useSetup> }) => {
    await act(async () => r.current.props.onSave());
    await waitFor(() => expect(r.current.props.dirty).toBe(0));
  };

  test('a Setup goal pick moves the flow target', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.edit(withRefunds(result)));
    expect(result.current.valueFlow!.target).toBe('orders:revenue:SUM');
    await act(async () => result.current.props.onPick('goal.metric', 'field:orders:refunds'));
    expect(result.current.valueFlow!.target).toBe('orders:refunds:SUM');
  });

  test("a star click stages one goal pick and Setup's goal row shows the starred metric", async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.edit(withRefunds(result)));
    const before = result.current.props.dirty;
    const row = JSON.stringify(rowOf(result, 'goal.metric'));
    await act(async () => result.current.valueFlow!.setTarget('orders:refunds:SUM'));
    expect(result.current.props.dirty).toBe(before + 1);
    expect(result.current.props.picked['goal.metric']).toBe('flow:orders:refunds:SUM');
    expect(result.current.valueFlow!.target).toBe('orders:refunds:SUM');
    expect(JSON.stringify(rowOf(result, 'goal.metric'))).not.toBe(row);
    expect(JSON.stringify(rowOf(result, 'goal.metric'))).toMatch(/[Rr]efunds/);
    await saveFlow(result);
    expect((await loadSetup(store)).settings.goal?.measure.field).toBe('refunds');
  });

  test("star, then a goal.plan pick, then cancelling that pick: Save writes the starred goal with the metric's own plan", async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store, { owox: dated() });
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.edit(withRefunds(result, refundsPlan)));
    await act(async () => result.current.valueFlow!.setTarget('orders:refunds:SUM'));
    await act(async () => result.current.props.onPick('goal.plan', 'field:orders:revenue_plan'));
    expect(result.current.valueFlow!.target).toBe('orders:refunds:SUM');
    expect(result.current.valueFlow!.goal?.plan?.measure.field).toBe('revenue_plan');
    await act(async () => result.current.props.onPick('goal.plan', null));
    await saveFlow(result);
    const { settings } = await loadSetup(store);
    expect(settings.goal?.measure.field).toBe('refunds');
    expect(settings.goal?.plan).toEqual(refundsPlan);
    expect(settings.flow!.classes.flatMap((c) => c.metrics).find((m) => m.id === 'orders:refunds:SUM')!.plan).toEqual(refundsPlan);
  });

  test('goal pick then star: star wins; star then goal.metric pick: the pick wins', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.edit(withRefunds(result)));
    await act(async () => result.current.props.onPick('goal.metric', 'field:orders:refunds'));
    await act(async () => result.current.valueFlow!.setTarget('orders:revenue:SUM'));
    expect(result.current.valueFlow!.target).toBe('orders:revenue:SUM');
    await act(async () => result.current.valueFlow!.setTarget('orders:refunds:SUM'));
    expect(result.current.valueFlow!.target).toBe('orders:refunds:SUM');
    await act(async () => result.current.props.onPick('goal.metric', 'field:orders:revenue'));
    expect(result.current.valueFlow!.target).toBe('orders:revenue:SUM');
    await saveFlow(result);
    expect((await loadSetup(store)).settings.goal?.measure.field).toBe('revenue');
  });

  test('Discard after a star drops it', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.edit(withRefunds(result)));
    await saveFlow(result);
    await act(async () => result.current.valueFlow!.setTarget('orders:refunds:SUM'));
    expect(result.current.props.dirty).toBe(1);
    await act(async () => result.current.props.onDiscard());
    expect(result.current.props.dirty).toBe(0);
    expect(result.current.valueFlow!.target).toBe('orders:revenue:SUM');
  });

  test("a cancelled goal.date pick never reaches the flow, even through a flow edit and a moved star", async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store, { owox: dated() });
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.edit(withRefunds(result)));
    await saveFlow(result);
    await act(async () => result.current.props.onPick('goal.date', 'field:orders:shipped'));
    await act(async () => result.current.valueFlow!.edit(rename(result)));
    await act(async () => result.current.props.onPick('goal.date', null));
    // one real edit: the renamed stage
    expect(result.current.props.dirty).toBe(1);
    await act(async () => result.current.valueFlow!.setTarget('orders:refunds:SUM'));
    await saveFlow(result);
    const { settings } = await loadSetup(store);
    expect(settings.flow!.classes.flatMap((c) => c.metrics).every((m) => m.fact.dateField !== 'shipped')).toBe(true);
    expect(JSON.stringify(settings.classes)).not.toContain('shipped');
    expect(settings.goal?.dateField).toBe('date');
  });

  test('a star on a metric that is gone is ignored', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.setTarget('orders:nothing:SUM'));
    expect(result.current.props.picked).toEqual({});
  });

  test('with a staged flow, cancelling a goal.date pick restores the saved date on Save', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store, { owox: dated() });
    await act(async () => result.current.valueFlow!.open());
    await saveFlow(result);
    await act(async () => result.current.props.onPick('goal.date', 'field:orders:shipped'));
    await act(async () => result.current.valueFlow!.edit(rename(result)));
    expect(result.current.valueFlow!.goal?.dateField).toBe('shipped');
    await act(async () => result.current.props.onPick('goal.date', null));
    await saveFlow(result);
    const { settings } = await loadSetup(store);
    expect(settings.goal?.dateField).toBe('date');
    expect(settings.flow!.classes.flatMap((c) => c.metrics).find((m) => m.id === 'orders:revenue:SUM')!.fact.dateField).toBe('date');
  });

  describe('goal picks with a flow', () => {

    test('a plan, date and shape pick with a staged flow survive in the draft and the saved doc', async () => {
      const store = memoryCollections(); await seed(store);
      const { result } = await start(store, { owox: dated() });
      await act(async () => result.current.valueFlow!.open());
      await act(async () => result.current.props.onPick('goal.plan', 'field:orders:revenue_plan'));
      await act(async () => result.current.props.onPick('goal.date', 'field:orders:shipped'));
      const shape = rowOf(result, 'goal.shape').options.find((o) => !o.recommended)!;
      await act(async () => result.current.props.onPick('goal.shape', shape.id));
      const m = result.current.valueFlow!.goal!;
      expect(m.plan?.measure.field).toBe('revenue_plan');
      expect(m.dateField).toBe('shipped');
      await saveFlow(result);
      const { settings } = await loadSetup(store);
      expect(settings.goal?.plan?.measure.field).toBe('revenue_plan');
      expect(settings.goal?.dateField).toBe('shipped');
      expect(settings.goal?.plan?.shape).toBe(m.plan!.shape);
      const saved = settings.flow!.classes.flatMap((c) => c.metrics).find((x) => x.id === 'orders:revenue:SUM')!;
      expect(saved.plan).toEqual(settings.goal!.plan);
    });

    test('with a saved flow, a later unrelated flow edit keeps the picked goal plan and date', async () => {
      const store = memoryCollections(); await seed(store);
      const { result } = await start(store, { owox: dated() });
      await act(async () => result.current.valueFlow!.open());
      await saveFlow(result);
      await act(async () => result.current.props.onPick('goal.plan', 'field:orders:revenue_plan'));
      await act(async () => result.current.props.onPick('goal.date', 'field:orders:shipped'));
      await saveFlow(result);
      await act(async () => result.current.valueFlow!.edit(rename(result)));
      await saveFlow(result);
      const { settings } = await loadSetup(store);
      expect(settings.flow?.classes[0]!.name).toBe('Spend');
      expect(settings.goal?.plan?.measure.field).toBe('revenue_plan');
      expect(settings.goal?.dateField).toBe('shipped');
    });

    test('with a saved flow and no save between, a goal plan pick then a flow edit keeps the pick', async () => {
      const store = memoryCollections(); await seed(store);
      const { result } = await start(store, { owox: dated() });
      await act(async () => result.current.valueFlow!.open());
      await saveFlow(result);
      await act(async () => result.current.props.onPick('goal.plan', 'field:orders:revenue_plan'));
      await act(async () => result.current.valueFlow!.edit(rename(result)));
      await saveFlow(result);
      expect((await loadSetup(store)).settings.goal?.plan?.measure.field).toBe('revenue_plan');
    });

    test('an aggregation pick moves the goal; the flow has no metric on it until one is added', async () => {
      const store = memoryCollections(); await seed(store);
      const { result } = await start(store, { owox: dated() });
      await act(async () => result.current.valueFlow!.open());
      const agg = rowOf(result, 'goal.aggregation').options.find((o) => !o.id.startsWith('agg:SUM'))!;
      await act(async () => result.current.props.onPick('goal.aggregation', agg.id));
      expect(result.current.valueFlow!.target).toBeNull();
      await saveFlow(result);
      expect((await loadSetup(store)).settings.goal?.measure.fn).toBe(agg.id.split(':')[1]);
    });
  });

  test('the proposal keeps its ids across Setup picks', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    const ids = () => result.current.valueFlow!.draft.flow.classes.map((c) => c.id).join();
    const before = ids();
    await act(async () => result.current.props.onPick(result.current.props.rows.find((r) => r.dismissable)!.id, 'dismiss'));
    expect(ids()).toBe(before);
  });

  test('a flow-only edit makes dirty above 0, the count the leave guard reads', async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store);
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.props.onSave());
    await waitFor(() => expect(result.current.props.dirty).toBe(0));
    await act(async () => result.current.valueFlow!.edit(rename(result)));
    expect(result.current.props.picked).toEqual({});
    expect(result.current.props.dirty).toBeGreaterThan(0);
  });

  test("a member's edit is ignored", async () => {
    const store = memoryCollections(); await seed(store);
    const { result } = await start(store, { isAdmin: false });
    expect(result.current.valueFlow!.readOnly).toBe(true);
    expect(result.current.valueFlow!.notice).toBe("An admin hasn't saved the funnel yet.");
    await act(async () => result.current.valueFlow!.open());
    await act(async () => result.current.valueFlow!.edit(rename(result)));
    expect(result.current.props.dirty).toBe(0);
    expect(result.current.valueFlow!.draft.flow.classes[0]!.name).not.toBe('Spend');
  });
});

test('the Open Funnel option switches a tab and is never staged', async () => {
  const { result } = renderHook(() => useSetup({ owox: owox(), store: memoryCollections(), generateWith: null, isAdmin: true, by: 'Ann', projectId: 'p1', now: () => new Date(), open: vi.fn(), onModel: vi.fn() }));
  await act(() => result.current.reload());
  const summary = result.current.props.rows.find((r) => r.id === 'valueflow.summary')!;
  expect(summary.options[0]!.action).toEqual({ kind: 'tab', tab: 'value-flow' });
  await act(async () => result.current.props.onPick('valueflow.summary', 'valueflow.open'));
  expect(result.current.props.picked).toEqual({});
  expect(result.current.props.dirty).toBe(0);
});
