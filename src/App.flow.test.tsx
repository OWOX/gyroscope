import { act, cleanup, fireEvent, render, screen, waitFor, within } from './test-host';
import { App, type AppDeps } from './App';
import { fakeOwox, type FakeOwoxData } from './owox/fake';
import { loadFlowPrefs, saveFlowPrefs } from './flow/prefs';
import { EMPTY_FLOW, type FlowPrefs } from './flow/types';
import { memoryCollections, saveViewSettings } from './store/collections';
import { EMPTY_SETUP, saveSetup } from './store/settings';

const OID = '11111111-1111-1111-1111-111111111111';
const SID = 's';
const CID = 'c';
const NOW = new Date('2026-10-24T10:00:00Z');
const mart = (id: string, title: string) => ({ id, title, status: 'PUBLISHED', description: null, contexts: [], modifiedAt: 't' });
const SESSIONS_STEP = { metric: { kind: 'uniqueCount' as const }, stack: 'source' };
const ORDERS_STEP = { metric: { kind: 'metric' as const, metricId: `${OID}:revenue:SUM` }, stack: 'status' };
/** Orders and Sessions selected, both stacked, Flow on. */
const FLOW_ON: FlowPrefs = { ...EMPTY_FLOW, on: true, selected: [OID, SID], steps: { [SID]: SESSIONS_STEP, [OID]: ORDERS_STEP } };

type Read = { id: string; options: Record<string, unknown> };

async function setup(opts: { prefs?: FlowPrefs; range?: boolean; failLink?: { on: boolean } } = {}) {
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
      ], mainUniqueCountKeyFields: ['id'] },
      [SID]: { availableSources: [], mainUniqueCountKeyFields: ['id'] },
      [CID]: { availableSources: [], mainUniqueCountKeyFields: ['id'] },
    },
    rows: (id, options) => {
      reads.push({ id, options });
      const column = (options.column as string[] | undefined) ?? [];
      const unique = (options.uniqueCount as string[] | undefined) ?? [];
      if (id === OID && (column.some((c) => c.includes('.')) || unique.includes('sessions'))) {
        if (opts.failLink?.on) throw new Error('boom');
        return [{ 'sessions.source': 'google', status: 'paid', sessions__unique_count: 50, 'revenue | SUM': 70 }];
      }
      if (id === SID && column.includes('source')) return [{ source: 'google', 'Unique Count': 60 }, { source: 'bing', 'Unique Count': 40 }];
      if (id === OID && column.includes('status')) return [{ status: 'paid', 'revenue | SUM': 90 }];
      return [{ 'revenue | SUM': 1234, 'Unique Count': 100 }];
    },
  };
  const owox = fakeOwox(d);
  const store = memoryCollections();
  await saveSetup(store, EMPTY_SETUP, { ...EMPTY_SETUP, coreClasses: [SID], goal: { martId: OID, measure: { field: 'revenue', fn: 'SUM' }, dateField: 'date', kind: 'flow', alias: 'Revenue', plan: null } }, 'Ann', NOW);
  if (opts.range !== false) await saveViewSettings(store, { defaultPreset: 'qtd', comparisonDefault: false, weekStart: 'monday' });
  if (opts.prefs) await saveFlowPrefs(store, opts.prefs);
  const deps: AppDeps = { owox, store, userId: 'u1', now: () => NOW };
  const traversals = () => owox.calls.filter((c) => c.path.startsWith('traverse:')).length;
  return { deps, store, owox, reads, traversals };
}
const ctx = () => ({ projectId: 'p', ui: { setRoute: vi.fn() } }) as never;
const card = (id: string) => document.querySelector<HTMLElement>(`[data-class-id="${id}"]`)!;
const flowSvg = () => screen.findByRole('group', { name: 'Flow' });
const settled = () => waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled());
const filterOf = (r: Read) => (r.options.filter as Record<string, unknown>[] | null) ?? [];

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Flow on the canvas', () => {
  it('selects two cards, turns Flow on, puts the top card last and hides the rest', async () => {
    const { deps } = await setup();
    render(<App ctx={ctx()} deps={deps} />);
    await screen.findByRole('button', { name: 'Date range' });
    await waitFor(() => expect(card(OID)).toBeTruthy());
    fireEvent.click(card(OID));
    fireEvent.click(card(SID));
    const flow = screen.getByRole('button', { name: 'Flow' });
    expect(flow).toBeEnabled();
    fireEvent.click(flow);
    await flowSvg();
    expect([...document.querySelectorAll('.gy-flow-step')].map((el) => el.getAttribute('aria-label'))).toEqual(['Sessions', 'Orders']);
    expect(card(OID)).toBeNull();
    expect(card(CID)).toBeNull();
    expect(document.querySelector('.gy-bands')).toBeNull();
    expect(screen.getByRole('button', { name: 'Flow' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('disables Flow with the first blocker as its tooltip', async () => {
    const { deps } = await setup();
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(card(OID)).toBeTruthy());
    fireEvent.click(card(OID));
    const flow = screen.getByRole('button', { name: 'Flow' });
    expect(flow).toBeDisabled();
    expect(flow).toHaveAccessibleDescription('Select 2 or more cards to see a flow');
  });

  it('turns Flow off when a card is unselected below 2, and keeps the selection', async () => {
    const { deps } = await setup({ prefs: FLOW_ON });
    render(<App ctx={ctx()} deps={deps} />);
    await flowSvg();
    // a card shown from an icon is not selectable: with Flow off, a click on a card unselects it
    fireEvent.click(screen.getByRole('button', { name: 'Flow' }));
    await waitFor(() => expect(document.querySelector('.gy-bands')).toBeTruthy());
    fireEvent.click(card(SID));
    await waitFor(() => expect(document.querySelector('.gy-bands')).toBeTruthy());
    expect(screen.queryByRole('group', { name: 'Flow' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Flow' })).toBeDisabled();
  });

  it('turns Flow off when the range is cleared', async () => {
    const { deps } = await setup({ prefs: FLOW_ON });
    render(<App ctx={ctx()} deps={deps} />);
    await flowSvg();
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear' }).at(-1)!);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    expect(screen.queryByRole('group', { name: 'Flow' })).toBeNull();
    const flow = screen.getByRole('button', { name: 'Flow' });
    expect(flow).toBeDisabled();
    expect(flow).toHaveAccessibleDescription('Pick a date range to see a flow');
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
    const link = reads.find((r) => r.id === OID && filterOf(r).some((f) => f.column === 'sessions.source'));
    expect(filterOf(link!)).toContainEqual({ column: 'sessions.source', operator: 'eq', value: 'google' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sessions · Source is google' }));
    expect(screen.queryByText('Sessions · Source is google')).toBeNull();
  });

  it('brings a saved flow back when a range is picked, without having turned it off on open', async () => {
    const { deps, store } = await setup({ prefs: FLOW_ON, range: false });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Flow' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await flowSvg();
    expect(await loadFlowPrefs(store)).toMatchObject({ on: true, selected: [OID, SID] });
  });

  it('picking an ontology card with no range sets the last 28 days, opens metrics and selects the card', async () => {
    const { deps } = await setup({ range: false });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    fireEvent.click(card(SID));
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeNull());
    expect(screen.getByRole('button', { name: 'Date range' })).toHaveTextContent(/28/);
    await waitFor(() => expect(card(SID)).toHaveAttribute('aria-pressed', 'true'));
    expect(card(SID)).toHaveAttribute('data-selected', 'true');
  });

  it('keeps the focus on the card after an Enter pick opens the metrics view', async () => {
    const { deps } = await setup({ range: false });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    card(SID).focus();
    fireEvent.keyDown(card(SID), { key: 'Enter' });
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(card(SID)));
    expect(card(SID)).toHaveAttribute('role', 'button');
  });

  it('picking an already selected ontology card keeps it selected', async () => {
    const { deps } = await setup({ range: false, prefs: { ...EMPTY_FLOW, selected: [SID] } });
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeTruthy());
    expect(card(SID)).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(card(SID));
    await waitFor(() => expect(document.querySelector('.gy-orbit')).toBeNull());
    await waitFor(() => expect(card(SID)).toHaveAttribute('aria-pressed', 'true'));
  });

  it('saves the flow for the member and restores it on the next open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { deps, store } = await setup();
    render(<App ctx={ctx()} deps={deps} />);
    await waitFor(() => expect(card(OID)).toBeTruthy());
    fireEvent.click(card(OID));
    fireEvent.click(card(SID));
    fireEvent.click(screen.getByRole('button', { name: 'Flow' }));
    await flowSvg();
    await act(async () => { vi.advanceTimersByTime(400); });
    await waitFor(async () => expect(await loadFlowPrefs(store)).toMatchObject({ on: true, selected: [OID, SID] }));
    cleanup();
    render(<App ctx={ctx()} deps={deps} />);
    await flowSvg();
    expect(screen.getByRole('button', { name: 'Flow' })).toHaveAttribute('aria-pressed', 'true');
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
    expect(await screen.findByText(/Couldn't load the flow: boom/)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Flow' })).toBeNull();
    await settled();
    const before = traversals();
    failLink.on = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await flowSvg();
    expect(traversals() - before).toBe(1);
    expect(screen.queryByText(/Couldn't load the flow/)).toBeNull();
  });
});
