import { act, cleanup, fireEvent, render, screen, waitFor, within } from './test-host';
import { App, type AppDeps } from './App';
import { fakeOwox, type FakeOwoxData } from './owox/fake';
import { loadFlowPrefs, saveFlowPrefs } from './flow/prefs';
import { EMPTY_FLOW, type FlowPrefs } from './flow/types';
import { memoryCollections, saveViewSettings } from './store/collections';
import { EMPTY_SETUP, saveSetup } from './store/settings';
import type { FlowSettings } from './value-flow/types';

const OID = '11111111-1111-1111-1111-111111111111';
const SID = 's';
const CID = 'c';
const NOW = new Date('2026-10-24T10:00:00Z');
const mart = (id: string, title: string) => ({ id, title, status: 'PUBLISHED', description: null, contexts: [], modifiedAt: 't' });
const SESSIONS_STEP = { metric: { kind: 'uniqueCount' as const }, stack: 'source' };
const ORDERS_STEP = { metric: { kind: 'metric' as const, metricId: `${OID}:revenue:SUM` }, stack: 'status' };
/** The saved value flow: Sessions leads to Orders, the critical class. */
const VALUE_FLOW: FlowSettings = {
  classes: [
    { id: 'fc-s', name: 'Sessions', entityMartId: SID, order: 0, metrics: [], dimensions: [] },
    { id: 'fc-o', name: 'Orders', entityMartId: OID, order: 0, dimensions: [], metrics: [{ id: `${OID}:revenue:SUM`, name: 'Revenue', fact: { martId: OID, measure: { field: 'revenue', fn: 'SUM' }, dateField: 'date', kind: 'flow', alias: 'Revenue' }, plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false }] },
  ],
  links: [{ id: 'fl-1', from: { classId: 'fc-s', metricId: null }, to: { classId: 'fc-o', metricId: null }, name: '' }],
};
/** Customers also lead to Orders: a second branch the member can add. */
const TREE_FLOW: FlowSettings = {
  classes: [...VALUE_FLOW.classes, { id: 'fc-c', name: 'Customers', entityMartId: CID, order: 1, metrics: [], dimensions: [] }],
  links: [...VALUE_FLOW.links, { id: 'fl-2', from: { classId: 'fc-c', metricId: null }, to: { classId: 'fc-o', metricId: null }, name: '' }],
};
/** Both steps stacked, Flow on. */
const FLOW_ON: FlowPrefs = { ...EMPTY_FLOW, on: true, steps: { [SID]: SESSIONS_STEP, [OID]: ORDERS_STEP } };

type Read = { id: string; options: Record<string, unknown> };

async function setup(opts: { prefs?: FlowPrefs; range?: boolean; failLink?: { on: boolean }; flow?: FlowSettings | null } = {}) {
  const reads: Read[] = [];
  const d: FakeOwoxData = {
    projectDescription: null,
    contexts: [],
    marts: [mart(OID, 'Orders'), mart(SID, 'Sessions'), mart(CID, 'Customers')],
    details: {
      [OID]: { id: OID, title: 'Orders', fields: [
        { name: 'id', type: 'STRING', isPrimaryKey: true }, { name: 'status', type: 'STRING', isPrimaryKey: false }, { name: 'date', type: 'DATE', isPrimaryKey: false },
        { name: 'revenue', type: 'FLOAT', alias: 'Revenue', isPrimaryKey: false },
        { name: 'sess', type: 'FLOAT', isPrimaryKey: false, calculated: { formula: 'COUNT({{ref path="sessions" field="id"}})', level: 'metric' } },
        { name: 'cust', type: 'FLOAT', isPrimaryKey: false, calculated: { formula: 'COUNT({{ref path="customers" field="id"}})', level: 'metric' } },
      ] },
      [SID]: { id: SID, title: 'Sessions', fields: [{ name: 'id', type: 'STRING', isPrimaryKey: true }, { name: 'source', type: 'STRING', alias: 'Source', isPrimaryKey: false }, { name: 'date', type: 'DATE', isPrimaryKey: false }] },
      [CID]: { id: CID, title: 'Customers', fields: [{ name: 'id', type: 'STRING', isPrimaryKey: true }, { name: 'created_at', type: 'TIMESTAMP', isPrimaryKey: false }] },
    },
    blendables: {
      [OID]: { availableSources: [
        { aliasPath: 'sessions', dataMartId: SID, title: 'Sessions', isAccessibleForReporting: true },
        { aliasPath: 'customers', dataMartId: CID, title: 'Customers', isAccessibleForReporting: true },
      ], mainUniqueCountKeyFields: ['id'], blendedFields: [{ name: 'sessions__source', aliasPath: 'sessions', originalFieldName: 'source' }, { name: 'sessions__date', aliasPath: 'sessions', originalFieldName: 'date' }, { name: 'customers__created_at', aliasPath: 'customers', originalFieldName: 'created_at' }] },
      [SID]: { availableSources: [], mainUniqueCountKeyFields: ['id'], blendedFields: [] },
      [CID]: { availableSources: [], mainUniqueCountKeyFields: ['id'], blendedFields: [] },
    },
    rows: (id, options) => {
      reads.push({ id, options });
      const column = (options.column as string[] | undefined) ?? [];
      const unique = (options.uniqueCount as string[] | undefined) ?? [];
      if (id === OID && unique.includes('customers')) return [{ status: 'paid', customers__unique_count: 20, 'revenue | SUM': 70 }];
      if (id === OID && (column.some((c) => c.includes('__')) || unique.includes('sessions'))) {
        if (opts.failLink?.on) throw new Error('boom');
        return [{ 'sessions__source': 'google', status: 'paid', sessions__unique_count: 50, 'revenue | SUM': 70 }];
      }
      if (id === SID && column.includes('source')) return [{ source: 'google', 'Unique Count': 60 }, { source: 'bing', 'Unique Count': 40 }];
      if (id === OID && column.includes('status')) return [{ status: 'paid', 'revenue | SUM': 90 }];
      return [{ 'revenue | SUM': 1234, 'Unique Count': 100 }];
    },
  };
  const owox = fakeOwox(d);
  const store = memoryCollections();
  await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, coreClasses: [SID], goal: { martId: OID, measure: { field: 'revenue', fn: 'SUM' }, dateField: 'date', kind: 'flow', alias: 'Revenue', plan: null }, flow: opts.flow === undefined ? VALUE_FLOW : opts.flow }, 'Ann', NOW);
  if (opts.range !== false) await saveViewSettings(store, { defaultPreset: 'qtd', comparisonDefault: false, weekStart: 'monday' });
  if (opts.prefs) await saveFlowPrefs(store, opts.prefs);
  const deps: AppDeps = { owox, store, userId: 'u1', now: () => NOW };
  const traversals = () => owox.calls.filter((c) => c.path.startsWith('traverse:')).length;
  return { deps, store, owox, reads, traversals };
}
const ctx = () => ({ projectId: 'p', ui: { setRoute: vi.fn() } }) as never;
const card = (id: string) => document.querySelector<HTMLElement>(`[data-class-id="${id}"]`)!;
const flowSvg = () => screen.findByRole('group', { name: 'Funnel' });
const settled = () => waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled());
const filterOf = (r: Read) => (r.options.filter as Record<string, unknown>[] | null) ?? [];

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Flow on the canvas', () => {
  it('turns Flow on with the funnel\'s classes as steps, in flow order, and hides the rest', async () => {
    const { deps } = await setup();
    render(<App ctx={ctx()} deps={deps} />);
    await screen.findByRole('button', { name: 'Date range' });
    await waitFor(() => expect(card(OID)).toBeTruthy());
    const flow = screen.getByRole('button', { name: 'Funnel' });
    await waitFor(() => expect(flow).toBeEnabled());
    fireEvent.click(flow);
    await flowSvg();
    expect([...document.querySelectorAll('.gy-flow-step')].map((el) => el.getAttribute('aria-label'))).toEqual(['Sessions', 'Orders']);
    expect(card(OID)).toBeNull();
    expect(card(CID)).toBeNull();
    expect(document.querySelector('.gy-bands')).toBeNull();
    expect(screen.getByRole('button', { name: 'Funnel' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables Flow and names the admin when no value flow is saved', async () => {
    const { deps } = await setup({ flow: null });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(card(OID)).toBeTruthy());
    const flow = screen.getByRole('button', { name: 'Funnel' });
    await waitFor(() => expect(flow).toHaveAccessibleDescription("An admin hasn't set up the funnel yet"));
    expect(flow).toBeDisabled();
  });

  it('turns Flow off when the range is cleared', async () => {
    const { deps } = await setup({ prefs: FLOW_ON });
    render(<App ctx={ctx()} deps={deps} />);
    await flowSvg();
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear' }).at(-1)!);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    expect(screen.queryByRole('group', { name: 'Funnel' })).toBeNull();
    const flow = screen.getByRole('button', { name: 'Funnel' });
    expect(flow).toBeDisabled();
    expect(flow).toHaveAccessibleDescription('Pick a date range to see a funnel');
  });

  it('adds an Include as a chip, applies it, and removes it', async () => {
    const { deps, reads } = await setup({ prefs: FLOW_ON });
    render(<App ctx={ctx()} deps={deps} />);
    await flowSvg();
    await settled();
    fireEvent.click(document.querySelector('[data-flow-node="0|google"]')!);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Include google' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Filter' }));
    expect(await screen.findByText('Sessions · Source is google')).toBeInTheDocument();
    const rule = { column: 'source', operator: 'eq', value: 'google' };
    await waitFor(() => expect(reads.some((r) => r.id === SID && filterOf(r).some((f) => f.column === rule.column && f.operator === rule.operator && f.value === rule.value))).toBe(true));
    const link = reads.find((r) => r.id === OID && filterOf(r).some((f) => f.column === 'sessions__source'));
    expect(filterOf(link!)).toContainEqual({ column: 'sessions__source', operator: 'eq', value: 'google' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sessions · Source is google' }));
    expect(screen.queryByText('Sessions · Source is google')).toBeNull();
  });

  it('brings a saved flow back when a range is picked, without having turned it off on open', async () => {
    const { deps, store } = await setup({ prefs: FLOW_ON, range: false });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Funnel' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await flowSvg();
    expect(await loadFlowPrefs(store)).toMatchObject({ on: true });
  });

  it('picking an ontology card opens the last 28 days with no selection', async () => {
    const { deps, store } = await setup({ range: false });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    fireEvent.click(card(SID));
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeNull());
    expect(screen.getByRole('button', { name: 'Date range' })).toHaveTextContent(/28/);
    await waitFor(() => expect(card(SID)).toBeTruthy());
    expect(card(SID)).not.toHaveAttribute('aria-pressed');
    expect(card(SID)).not.toHaveAttribute('role', 'button');
    expect(await loadFlowPrefs(store)).toMatchObject({ selected: [] });
  });

  it('keeps the focus on the class after an Enter pick opens the metrics view', async () => {
    const { deps } = await setup({ range: false });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    card(SID).focus();
    fireEvent.keyDown(card(SID), { key: 'Enter' });
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeNull());
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    expect(document.activeElement).toBe(card(SID));
  });

  it('saves the flow switch for the member and restores it on the next open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { deps, store } = await setup();
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(card(OID)).toBeTruthy());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Funnel' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Funnel' }));
    await flowSvg();
    await act(async () => { vi.advanceTimersByTime(400); });
    await waitFor(async () => expect(await loadFlowPrefs(store)).toMatchObject({ on: true }));
    cleanup();
    render(<App ctx={ctx()} deps={deps} />);
    await flowSvg();
    expect(screen.getByRole('button', { name: 'Funnel' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelectorAll('.gy-flow-step')).toHaveLength(2);
    expect(card(CID)).toBeNull();
  });

  it('changes a step Stack by from its menu, rereading only that step', async () => {
    const { deps, traversals } = await setup({ prefs: FLOW_ON });
    render(<App ctx={ctx()} deps={deps} />);
    await flowSvg();
    await settled();
    const before = traversals();
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Sessions' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    const menu = screen.getByRole('menu', { name: 'Sessions step' });
    expect(within(menu).getByRole('menuitem', { name: 'Metric' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Stack by' }));
    expect(screen.getByRole('menuitemradio', { name: 'Source' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'No stacking' }));
    await flowSvg();
    await waitFor(() => expect(traversals() - before).toBe(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(traversals() - before).toBe(2);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('shows an error with Retry when a read fails, and Retry rereads only it', async () => {
    const failLink = { on: true };
    const { deps, traversals } = await setup({ prefs: FLOW_ON, failLink });
    render(<App ctx={ctx()} deps={deps} />);
    expect(await screen.findByText(/Couldn't load the funnel: boom/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Funnel' })).toBeNull();
    await settled();
    const before = traversals();
    failLink.on = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await flowSvg();
    expect(traversals() - before).toBe(1);
    expect(screen.queryByText(/Couldn't load the flow/)).toBeNull();
  });

  describe('choosing the shown classes', () => {
    const titles = () => [...document.querySelectorAll('.gy-flow-step')].map((el) => el.getAttribute('aria-label'));

    it('+ Add class adds a class from the tree and saves the member choice', async () => {
      const { deps, store } = await setup({ prefs: FLOW_ON, flow: TREE_FLOW });
      render(<App ctx={ctx()} deps={deps} />);
      await flowSvg();
      await settled();
      expect(titles()).toEqual(['Sessions', 'Orders']);
      fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
      expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Customers']);
      fireEvent.click(screen.getByRole('menuitem', { name: 'Customers' }));
      await waitFor(() => expect(titles()).toEqual(['Sessions', 'Customers', 'Orders']));
      await flowSvg();
      await waitFor(async () => expect((await loadFlowPrefs(store)).shown).toEqual([OID, SID, CID]), { timeout: 2000 });
      expect(screen.getByRole('button', { name: '+ Add class' })).toBeDisabled();
    });

    it('Remove from funnel removes the step', async () => {
      const { deps, store } = await setup({ prefs: { ...FLOW_ON, shown: [OID, SID, CID] }, flow: TREE_FLOW });
      render(<App ctx={ctx()} deps={deps} />);
      await flowSvg();
      await waitFor(() => expect(titles()).toEqual(['Sessions', 'Customers', 'Orders']));
      fireEvent.pointerEnter(screen.getByRole('button', { name: 'Sessions' }));
      fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from funnel' }));
      await waitFor(() => expect(titles()).toEqual(['Customers', 'Orders']));
      await waitFor(async () => expect((await loadFlowPrefs(store)).shown).toEqual([OID, CID]), { timeout: 2000 });
    });

    it('a saved choice that no longer joins drops with a note', async () => {
      const gone: FlowSettings = {
        classes: [...VALUE_FLOW.classes, { id: 'fc-a', name: 'Ad campaigns', entityMartId: 'ads', order: 1, metrics: [], dimensions: [] }],
        links: [...VALUE_FLOW.links, { id: 'fl-3', from: { classId: 'fc-a', metricId: null }, to: { classId: 'fc-s', metricId: null }, name: '' }],
      };
      const { deps } = await setup({ prefs: { ...FLOW_ON, shown: [OID, SID, 'ads'] }, flow: gone });
      render(<App ctx={ctx()} deps={deps} />);
      await flowSvg();
      expect(await screen.findByText('Not shown any more: Ad campaigns')).toBeInTheDocument();
      expect(titles()).toEqual(['Sessions', 'Orders']);
    });

    it('the Flow button is off until a class leads to the critical class', async () => {
      const alone: FlowSettings = { classes: VALUE_FLOW.classes, links: [] };
      const { deps } = await setup({ flow: alone });
      render(<App ctx={ctx()} deps={deps} />);
      await waitFor(() => expect(card(OID)).toBeTruthy());
      const flow = screen.getByRole('button', { name: 'Funnel' });
      await waitFor(() => expect(flow).toHaveAccessibleDescription('Nothing leads to Orders yet'));
      expect(flow).toBeDisabled();
    });
  });
});
