import { describe } from 'vitest';
import { buildRows, type RowsInput } from './rows';
import { BLOCKS } from './catalog';
import { EMPTY_SETUP } from '../store/settings';
import { deriveModel, type Graph } from '../model/derive';
import type { MartNode } from '../model/graph';
import type { ProjectSettingsV5 } from '../types';

const f = (name: string, type: string, over: object = {}) => ({ name, type, isPrimaryKey: false, ...over });
const node = (id: string, fields: object[], key?: string): MartNode => ({ id, title: id[0]!.toUpperCase() + id.slice(1), contexts: [], detail: { id, title: id, fields: fields as never }, blendable: { availableSources: [], mainUniqueCountKeyFields: key ? [key] : [] } });
const orders = node('orders', [f('order_id', 'STRING', { isPrimaryKey: true }), f('date', 'DATE'), f('revenue', 'NUMERIC'), f('revenue_plan', 'NUMERIC')], 'order_id');
const graph = (nodes: MartNode[]): Graph => ({ inputs: { projectDescription: null, contexts: [], contextsOk: true, marts: nodes.map((n) => ({ id: n.id, title: n.title, status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' })) }, nodes, failed: new Map() });
const input = (settings: ProjectSettingsV5, nodes = [orders], over: Partial<RowsInput> = {}): RowsInput => {
  const g = graph(nodes); const d = deriveModel(settings, g);
  return { settings, graph: g, model: d.ok ? d.model : null, legacyCore: [], projectId: 'p1', hasAi: false, ai: {}, aiPending: new Set(), ...over };
};
const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null };

test('every row has options and exactly one recommended, for a new and a filled project, with and without AI', () => {
  for (const s of [EMPTY_SETUP, { ...EMPTY_SETUP, goal, updatedAt: 't' }])
    for (const hasAi of [false, true])
      for (const r of buildRows(input(s, [orders], { hasAi }))) {
        expect(r.options.length, r.id).toBeGreaterThan(0);
        expect(r.options.filter((o) => o.recommended), r.id).toHaveLength(1);
      }
});

test('a project with no Data Marts still recommends something on every row', () => {
  for (const r of buildRows(input(EMPTY_SETUP, []))) expect(r.options.filter((o) => o.recommended), r.id).toHaveLength(1);
});

test('a new project: the goal rows are open errors recommending revenue and date', () => {
  const rows = buildRows(input(EMPTY_SETUP));
  const metric = rows.find((r) => r.id === 'goal.metric')!;
  expect(metric).toMatchObject({ severity: 'error', state: 'open', current: null, title: 'Business Critical Number', question: 'What is the main business goal?' });
  expect(metric.options.find((o) => o.recommended)!.id).toBe('field:orders:revenue');
  expect(rows.find((r) => r.id === 'goal.date')!.options.find((o) => o.recommended)!.id).toBe('field:orders:date');
});

test('accepting the recommended critical number sets the goal', () => {
  const rows = buildRows(input(EMPTY_SETUP));
  const opt = rows.find((r) => r.id === 'goal.metric')!.options.find((o) => o.recommended)!;
  if (opt.action.kind !== 'set') throw new Error();
  expect(opt.action.next(EMPTY_SETUP).goal).toMatchObject({ martId: 'orders', measure: { field: 'revenue', fn: 'SUM' }, kind: 'flow' });
});

test('an AI pick that names a real option becomes the recommendation; an unknown one is ignored', () => {
  const two = node('orders', [...orders.detail.fields, f('profit', 'NUMERIC')], 'order_id');
  expect(buildRows(input(EMPTY_SETUP, [two], { ai: { 'goal.metric': 'field:orders:profit' } })).find((r) => r.id === 'goal.metric')!.options.find((o) => o.recommended)!.id).toBe('field:orders:profit');
  expect(buildRows(input(EMPTY_SETUP, [two], { ai: { 'goal.metric': 'field:orders:nope' } })).find((r) => r.id === 'goal.metric')!.options.find((o) => o.recommended)!.id).toBe('field:orders:revenue');
});

test('a saved goal field that is gone is broken, recommending the closest field', () => {
  const s = { ...EMPTY_SETUP, goal: { ...goal, measure: { field: 'revenue_old', fn: 'SUM' as const } }, updatedAt: 't' };
  const r = buildRows(input(s)).find((x) => x.id === 'goal.metric')!;
  expect(r.state).toBe('broken');
  expect(r.detail).toBe("revenue_old isn't in Orders any more");
  expect(r.options.find((o) => o.recommended)!.id).toBe('field:orders:revenue');
});

test('a Data Mart whose schema failed to load marks its rows as errors with the reason', () => {
  const g = graph([orders]); g.failed.set('orders', 'HTTP 500');
  const s = { ...EMPTY_SETUP, goal, updatedAt: 't' };
  const r = buildRows({ ...input(s), graph: { ...g, nodes: [] } }).find((x) => x.id === 'goal.metric')!;
  expect(r).toMatchObject({ state: 'error', detail: "Couldn't check: HTTP 500" });
});

test('a dismissed notice is done', () => {
  const s = { ...EMPTY_SETUP, goal, dismissed: ['goal.description'], updatedAt: 't' };
  expect(buildRows(input(s)).find((x) => x.id === 'goal.description')!).toMatchObject({ state: 'done', current: 'Not needed' });
});

// a second Data Mart the first one references, so core, class, ratio and check rows have something to show
const ref = (path: string, field: string) => `{{ref path="${path}" field="${field}"}}`;
const customers = node('customers', [f('customer_id', 'STRING', { isPrimaryKey: true }), f('created_at', 'DATE'), f('ltv', 'NUMERIC'), f('conv_rate', 'NUMERIC')], 'customer_id');
const linked = (): MartNode => ({ ...orders, blendable: { availableSources: [{ aliasPath: 'customers', dataMartId: 'customers', title: 'Customers', isAccessibleForReporting: true }], mainUniqueCountKeyFields: ['order_id'] }, detail: { ...orders.detail, fields: [...orders.detail.fields, { name: 'cust_ltv', type: 'FLOAT', isPrimaryKey: false, calculated: { formula: `AVG(${ref('customers', 'ltv')})`, level: 'metric' as const } }] as never } });
const filled: ProjectSettingsV5 = { ...EMPTY_SETUP, goal, updatedAt: 't' };
const rec = (r: { options: { id: string; recommended: boolean }[] }) => r.options.find((o) => o.recommended)!.id;
const byId = (rows: ReturnType<typeof buildRows>, id: string) => rows.find((r) => r.id === id)!;

describe('rows over a connected project', () => {
  const rows = (s = filled, over: Partial<RowsInput> = {}) => buildRows(input(s, [linked(), customers], over));

  test('core rows live in the goal block, titled Core Classes, and the catalog has no separate core block', () => {
    const r = byId(rows(), 'core.classes');
    expect(r).toMatchObject({ block: 'goal', title: 'Core Classes' });
    expect(BLOCKS.map((b) => b.id)).not.toContain('core');
    expect(BLOCKS.find((b) => b.id === 'goal')!.title).toBe('Goal & Core Classes');
  });

  test('core: a checkbox per candidate with the recommended ones marked, and checking every candidate completes the row', () => {
    const r = byId(rows(), 'core.classes');
    expect(r).toMatchObject({ state: 'open', current: null, options: [] });
    expect(r.multi!.items).toMatchObject([{ path: 'customers', label: 'Customers', martId: 'customers', icon: 'mart', recommended: true, link: '/ui/p1/data-marts/customers/data-setup' }]);
    expect(r.multi).toMatchObject({ max: 7, checked: [] });
    expect(byId(rows({ ...filled, coreClasses: ['customers'] }), 'core.classes').state).toBe('done');
  });

  test('core: Save writes the checked classes in checkbox order, an unknown id or more than 7 is refused, unchecking all writes []', () => {
    const m = byId(rows({ ...filled, coreClasses: ['customers'] }), 'core.classes').multi!;
    const run = (paths: string[]) => { const a = m.action(paths); return a?.kind === 'set' ? a.next({ ...filled, coreClasses: ['customers'] }).coreClasses : a; };
    expect(run([])).toEqual([]);
    expect(run(['customers'])).toEqual(['customers']);
    expect(run(['nope'])).toBeUndefined();
    expect(m.action(Array.from({ length: 8 }, (_, i) => `c${i}`))).toBeUndefined();
  });

  test('core: chosen classes come first in saved order, then the other candidates; a chosen id outside the candidates is listed', () => {
    const r = byId(rows({ ...filled, coreClasses: ['orders', 'gone'] }), 'core.classes');
    expect(r.multi!.items.map((i) => i.path)).toEqual(['orders', 'gone', 'customers']);
    expect(r.multi!.items.find((i) => i.path === 'customers')!.recommended).toBe(true);
    expect(r.state).toBe('broken');
  });

  test('core: with no candidates the row keeps its "Not available yet" link and has no checkboxes', () => {
    const r = byId(buildRows(input(EMPTY_SETUP, [])), 'core.classes');
    expect(r.multi).toBeUndefined();
    expect(r.options).toMatchObject([{ id: 'none', action: { kind: 'open', path: '/ui/p1/data-marts' } }]);
  });

  test('core: a Data Mart no join reaches is not offered', () => {
    const other = node('other', [f('other_id', 'STRING', { isPrimaryKey: true })], 'other_id');
    const r = byId(buildRows(input(filled, [linked(), customers, other])), 'core.classes');
    expect(r.multi!.items.map((i) => [i.path, i.recommended])).toEqual([['customers', true]]);
  });

  test('core: a saved choice with no relationship to the goal stays checked and shown, and the row is broken', () => {
    const other = node('other', [f('other_id', 'STRING', { isPrimaryKey: true })], 'other_id');
    const r = byId(buildRows(input({ ...filled, coreClasses: ['other'] }, [linked(), customers, other])), 'core.classes');
    expect(r.multi!.items.map((i) => i.path)).toEqual(['other', 'customers']);
    expect(r.multi!.checked).toEqual(['other']);
    expect(r).toMatchObject({ state: 'broken', detail: "Other has no relationship with the critical number's Data Mart" });
  });

  test('core: with no candidates the link asks for relationships and opens the goal Data Mart, or the list without a goal', () => {
    const label = "Not available yet: add relationships from the critical number's Data Mart";
    const other = node('other', [f('other_id', 'STRING', { isPrimaryKey: true })], 'other_id');
    const withGoal = byId(buildRows(input(filled, [orders, other])), 'core.classes');
    expect(withGoal.options).toMatchObject([{ id: 'none', label, action: { kind: 'open', path: '/ui/p1/data-marts/orders/data-setup' } }]);
    expect(byId(buildRows(input(EMPTY_SETUP, [])), 'core.classes').options).toMatchObject([{ label, action: { path: '/ui/p1/data-marts' } }]);
  });

  test('core: a failed goal schema makes the row an error and skips the relationship check', () => {
    const g = graph([customers]); g.failed.set('orders', 'HTTP 500');
    const r = byId(buildRows({ ...input({ ...filled, coreClasses: ['customers'] }, [customers]), graph: g }), 'core.classes');
    expect(r).toMatchObject({ state: 'error', detail: "Couldn't check: HTTP 500" });
  });

  test('core: unticking the only saved unrelated choice leaves a draft with no list, so nothing stays checked', () => {
    const other = node('other', [f('other_id', 'STRING', { isPrimaryKey: true })], 'other_id');
    const r = byId(buildRows(input({ ...filled, coreClasses: ['other'] }, [orders, other])), 'core.classes');
    const a = r.multi!.action([]);
    if (a?.kind !== 'set') throw new Error();
    const draft = byId(buildRows(input(a.next({ ...filled, coreClasses: ['other'] }), [orders, other])), 'core.classes');
    expect(draft.multi).toBeUndefined();
  });

  test('core: the goal saved as a core class is broken with its own message', () => {
    const r = byId(buildRows(input({ ...filled, coreClasses: ['orders'] }, [linked(), customers])), 'core.classes');
    expect(r).toMatchObject({ state: 'broken', detail: "Orders is the critical number's Data Mart, not a core class" });
  });

  test('core: with no saved goal, an unrelated saved choice is not flagged', () => {
    const other = node('other', [f('other_id', 'STRING', { isPrimaryKey: true })], 'other_id');
    const r = byId(buildRows(input({ ...EMPTY_SETUP, coreClasses: ['other'] }, [linked(), customers, other])), 'core.classes');
    expect(r.state).not.toBe('broken');
    expect(r.detail).toBeUndefined();
  });

  test('class rows exist only with a model; the goal and core classes are warnings, others notices', () => {
    expect(buildRows(input(EMPTY_SETUP, [linked(), customers])).some((r) => r.id.startsWith('class:'))).toBe(false);
    const a = rows();
    expect(byId(a, 'class:orders.key').severity).toBe('warning');
    expect(byId(a, 'class:customers.key').severity).toBe('notice');
    expect(byId(rows({ ...filled, coreClasses: ['customers'] }), 'class:customers.key').severity).toBe('warning');
    expect(byId(a, 'class:orders.key').group).toBe('Orders');
  });

  test('the extra-numbers options link: the combined pick to its one field or to the class, and the link names its destination', () => {
    const r = byId(rows(), 'class:orders.shown');
    const picks = r.options.filter((o) => o.id.startsWith('shown:') && o.id !== 'shown:none');
    expect(picks.length).toBeGreaterThan(0);
    for (const o of picks) expect(o.link, o.id).toMatch(/^\/ui\/p1\/data-marts\/orders\/data-setup/);
    const only = picks.filter((o) => o.link?.includes('?field='));
    expect(only.length).toBeGreaterThan(0);
    for (const o of only) expect(o.linkLabel).toMatch(/^Orders · /);
    const multi = picks.find((o) => o.id.includes(','));
    if (multi) { expect(multi.link).toBe('/ui/p1/data-marts/orders/data-setup'); expect(multi.linkLabel).toBe('Orders'); }
    expect(byId(rows({ ...filled, coreClasses: ['orders'] }), 'core.classes').multi!.items.find((i) => i.path === 'orders')!.linkLabel).toBe('Orders');
  });

  test('a saved shown number gets a plan row and a format row recommending percent for a rate', () => {
    const s = { ...filled, classes: { customers: { keyMetricId: null, shown: [{ martId: 'customers', measure: { field: 'conv_rate', fn: 'SUM' as const }, dateField: 'created_at', kind: 'flow' as const, alias: 'conv_rate' }] } } };
    const a = rows(s);
    const fmt = a.find((r) => r.id.endsWith('.format'))!;
    expect(rec(fmt)).toBe('format:percent');
    expect(fmt.title).toBe('conv_rate Format');
    expect(a.some((r) => r.id.endsWith('.plan') && r.id.startsWith('metric:'))).toBe(true);
  });

  test('every option that links to a Data Mart carries that mart id, for its icon', () => {
    const add = rows().find((r) => r.block === 'ratios')!.options.find((o) => o.id === 'ratio:add')!;
    if (add.action.kind !== 'set') throw new Error();
    const withRatio = add.action.next(filled);
    const all = [...rows(), ...rows({ ...filled, coreClasses: ['orders'] }), ...rows(withRatio)].flatMap((r) => r.options.filter((o) => o.link).map((o) => ({ r: r.id, o })));
    for (const k of ['ratio:add', 'ratio:remove', 'shown:', 'field:', 'metric:']) expect(all.some(({ o }) => o.id.startsWith(k)), k).toBe(true);
    expect(all.length).toBeGreaterThan(5);
    for (const { r, o } of all) { expect(o.martId, `${r} ${o.id}`).toBeTruthy(); expect(o.link, `${r} ${o.id}`).toContain(`/data-marts/${encodeURIComponent(o.martId!)}/`); }
  });

  test('a ratio key option reads as the ratio name alone', () => {
    const add = rows().find((r) => r.block === 'ratios')!.options.find((o) => o.id === 'ratio:add')!;
    if (add.action.kind !== 'set') throw new Error();
    const next = add.action.next(filled);
    const ratio = next.ratios[0]!;
    const opt = rows(next).filter((r) => r.id.endsWith('.key')).flatMap((r) => r.options).find((o) => o.id === `metric:${ratio.id}`)!;
    expect(opt.label).toBe(ratio.name);
    expect(opt.label).not.toContain(' · ');
  });

  test('a ratio between connected classes is offered, added through settings, and skipping hides it', () => {
    const open = rows().filter((r) => r.block === 'ratios');
    expect(open).toHaveLength(1);
    expect(rec(open[0]!)).toBe('ratio:add');
    const add = open[0]!.options.find((o) => o.id === 'ratio:add')!;
    if (add.action.kind !== 'set') throw new Error();
    const next = add.action.next(filled);
    expect(next.ratios).toHaveLength(1);
    const saved = rows(next).filter((r) => r.block === 'ratios');
    expect(saved[0]).toMatchObject({ state: 'done', dismissable: false });
    expect(rec(saved[0]!)).toBe('ratio:keep');
    const skipped = rows({ ...filled, dismissed: [open[0]!.id] }).filter((r) => r.block === 'ratios');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ state: 'done', current: 'Skipped', dismissed: true });
  });

  test('data checks: pass on a healthy goal, and offer the OWOX page when the goal has no key', () => {
    const a = rows();
    expect(byId(a, 'check.goal.pk').state).toBe('done');
    expect(byId(a, 'check.goal.access').state).toBe('done');
    const noKey = { ...orders, detail: { ...orders.detail, fields: orders.detail.fields.map((x) => ({ ...x, isPrimaryKey: false })) as never } };
    const b = buildRows(input(filled, [noKey]));
    const pk = byId(b, 'check.goal.pk');
    expect(pk).toMatchObject({ state: 'open', severity: 'error' });
    expect(pk.options[0]).toMatchObject({ label: 'Set order_id as the primary key', action: { kind: 'open', path: '/ui/p1/data-marts/orders/data-setup' } });
  });

  test('a core class that does not connect to the goal offers a calculated field on the goal', () => {
    const lone = node('stores', [f('store_id', 'STRING', { isPrimaryKey: true })], 'store_id');
    const r = byId(buildRows(input({ ...filled, coreClasses: ['stores'] }, [orders, lone])), 'check.core.toGoal:stores');
    expect(r.state).toBe('open');
    expect(r.options[0]!.label).toBe('Join Stores to Orders in OWOX, or add a calculated field that references Stores.store_id');
  });

  test('a core class joined to the goal through another Data Mart passes the connected check', () => {
    const goalNode = { ...orders, blendable: { ...orders.blendable, availableSources: [{ aliasPath: 'm', dataMartId: 'mid', title: 'Mid', isAccessibleForReporting: true }, { aliasPath: 'm.s', dataMartId: 'stores', title: 'Stores', isAccessibleForReporting: true }] } };
    const mid = node('mid', [f('id', 'STRING', { isPrimaryKey: true })], 'id');
    const stores = node('stores', [f('store_id', 'STRING', { isPrimaryKey: true })], 'store_id');
    expect(byId(buildRows(input({ ...filled, coreClasses: ['stores'] }, [goalNode, mid, stores])), 'check.core.toGoal:stores').state).toBe('done');
  });

  test('an unpublished Data Mart the settings use fails the access check', () => {
    const g = graph([linked(), customers]);
    g.inputs.marts[1]!.status = 'DRAFT';
    const s = { ...filled, coreClasses: ['customers'] };
    const d = deriveModel(s, g);
    const r = byId(buildRows({ ...input(s), graph: g, model: d.ok ? d.model : null }), 'check.access');
    expect(r).toMatchObject({ state: 'open', severity: 'warning', detail: "You can't access Customers" });
  });
});

test('field labels read "Data Mart · field" in options, current values and links', () => {
  const m = byId(buildRows(input(filled)), 'goal.metric');
  expect(m.current).toBe('Orders · revenue');
  expect(m.options.find((o) => o.id === 'field:orders:revenue')).toMatchObject({ label: 'Orders · revenue', linkLabel: 'Orders · revenue' });
});

test('the description table names the Plan cell as Data Mart · field alias', () => {
  const plan = { martId: 'orders', measure: { field: 'revenue_plan', fn: 'SUM' as const }, dateField: 'date', shape: 'daily' as const };
  const a = byId(buildRows(input({ ...filled, goal: { ...goal, plan } })), 'goal.description').options[0]!.action as { text: string };
  expect(a.text).toContain('[Orders · revenue_plan](/ui/p1/data-marts/orders/data-setup?field=revenue_plan)');
  expect(a.text).toContain('[Orders · revenue](/ui/p1/data-marts/orders/data-setup?field=revenue)');
});

test('a unique count reads as the Data Mart name alone, not "Orders · orders"', () => {
  const r = byId(buildRows(input(filled, [linked(), customers])), 'class:orders.key');
  expect(r.options.some((o) => o.label === 'orders')).toBe(true);
  expect(r.options.some((o) => o.label === 'Orders · orders')).toBe(false);
  expect(byId(buildRows(input({ ...filled, classes: { orders: { keyMetricId: r.options.find((o) => o.label === 'orders')!.id.slice(7), shown: [] } } }, [linked(), customers])), 'class:orders.key').current).toBe('orders');
});

test('a field named like its Data Mart keeps both parts: "revenue · revenue"', () => {
  const mart = { ...node('revenue', [f('id', 'STRING', { isPrimaryKey: true }), f('date', 'DATE'), f('revenue', 'NUMERIC')], 'id'), title: 'revenue' };
  const g = { martId: 'revenue', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'revenue', plan: null };
  const m = byId(buildRows(input({ ...EMPTY_SETUP, goal: g, updatedAt: 't' }, [mart])), 'goal.metric');
  expect(m.current).toBe('revenue · revenue');
  expect(m.options.find((o) => o.id === 'field:revenue:revenue')).toMatchObject({ label: 'revenue · revenue', linkLabel: 'revenue · revenue' });
});

describe('rows by block', () => {
  test('goal description is done once the project description links the goal field, and appends the one-row table otherwise', () => {
    const open = byId(buildRows(input(filled)), 'goal.description');
    expect(open.state).toBe('open');
    const opt = open.options[0]!;
    expect(opt.action).toMatchObject({ kind: 'append', scope: 'project', text: '| Role | Metric | Plan | Fact |\n|---|---|---|---|\n| Critical number | revenue |  | [Orders · revenue](/ui/p1/data-marts/orders/data-setup?field=revenue) |' });
    const id = '0f0e0d0c-0b0a-4908-8706-050403020100';
    const g = graph([{ ...orders, id }]);
    g.inputs.projectDescription = `| Role | Metric | Plan | Fact |\n|---|---|---|---|\n| Critical number | Revenue | | [Revenue](/ui/p1/data-marts/${id}/data-setup?field=revenue) |`;
    const s = { ...filled, goal: { ...goal, martId: id } };
    const d = deriveModel(s, g);
    expect(byId(buildRows({ ...input(s), graph: g, model: d.ok ? d.model : null }), 'goal.description').state).toBe('done');
  });

  test('the plan row ends with "No plan yet", which saves no plan and dismisses the row; the shape row follows a plan', () => {
    const withPlan = node('orders', [...orders.detail.fields], 'order_id');
    const plan = buildRows(input(filled, [withPlan])).find((r) => r.id === 'goal.plan')!;
    expect(rec(plan)).toBe('field:orders:revenue_plan');
    const none = plan.options.at(-1)!;
    expect(none.id).toBe('none');
    if (none.action.kind !== 'set') throw new Error();
    const next = none.action.next(filled);
    expect(next.goal!.plan).toBeNull();
    expect(next.dismissed).toContain('goal.plan');
    expect(buildRows(input(filled, [withPlan])).some((r) => r.id === 'goal.shape')).toBe(false);
    const picked = plan.options[0]!.action;
    if (picked.kind !== 'set') throw new Error();
    const s = picked.next(filled);
    expect(s.goal!.plan).toMatchObject({ martId: 'orders', dateField: 'date', shape: 'daily' });
    expect(rec(byId(buildRows(input(s, [withPlan])), 'goal.shape'))).toBe('shape:daily');
  });

  test('teams: contexts become rows per team, with the team name in the title', () => {
    const g = graph([{ ...orders, contexts: [{ id: 'c1', name: 'Sales' }] }]);
    g.inputs.contexts = [{ id: 'c1', name: 'Sales', description: 'Closes **deals**' }, { id: 'c2', name: 'Marketing', description: null }];
    const a = buildRows({ ...input(filled), graph: g });
    expect(byId(a, 'teams.exist').state).toBe('done');
    expect(byId(a, 'teams.exist').title).toBe('Contexts That Move the Needle');
    expect(BLOCKS.find((b) => b.id === 'teams')!.title).toBe('Contexts');
    expect(a.filter((r) => r.block === 'teams').map((r) => `${r.title} ${r.question} ${r.why}`).join(' ')).not.toMatch(/\b[Tt]eams?\b/);
    expect(byId(a, 'team:c1.metric')).toMatchObject({ title: 'Sales Critical Number', group: 'Sales', severity: 'warning' });
    expect(rec(byId(a, 'team:c1.metric'))).toBe('field:orders:revenue');
    expect(byId(a, 'team:c1.metric').question).toBe('Which number shows whether Sales moves the needle?');
    expect(byId(a, 'teams.exist').currentList).toEqual(['Sales', 'Marketing']);
    expect(byId(a, 'team:c1.plan')).toMatchObject({ groupDescription: 'Closes **deals**', groupLink: '/ui/p1/project-settings/contexts?context=c1' });
    expect(byId(a, 'team:c2.plan').groupDescription).toBeUndefined();
    expect(byId(a, 'team:c2.description').options[0]!.action).toMatchObject({ kind: 'append', scope: { contextId: 'c2' } });
  });

  test('needle contexts: a checkbox per OWOX context, all checked while null; unchecked contexts have no rows', () => {
    const g = graph([{ ...orders, contexts: [{ id: 'c1', name: 'Sales' }] }]);
    g.inputs.contexts = [{ id: 'c1', name: 'Sales', description: 'Closes **deals**' }, { id: 'c2', name: 'Marketing', description: null }];
    const all = byId(buildRows({ ...input(filled), graph: g }), 'teams.exist');
    expect(all.multi).toMatchObject({ checked: ['c1', 'c2'] });
    expect(all.multi!.items).toMatchObject([{ path: 'c1', label: 'Sales', icon: 'context', description: 'Closes **deals**', link: '/ui/p1/project-settings/contexts?context=c1' }, { path: 'c2', label: 'Marketing', icon: 'context' }]);
    expect(all.multi!.items[1]!.description).toBeUndefined();
    const a = buildRows({ ...input({ ...filled, needleContexts: ['c1', 'ghost'] }), graph: g });
    const t = byId(a, 'teams.exist');
    expect(t).toMatchObject({ state: 'open', currentList: ['Sales'], current: 'Sales' });
    expect(t.multi!.checked).toEqual(['c1']);
    expect(a.some((r) => r.id.startsWith('team:c2'))).toBe(false);
    expect(a.some((r) => r.id.startsWith('team:c1'))).toBe(true);
    const none = buildRows({ ...input({ ...filled, needleContexts: [] }), graph: g });
    expect(none.some((r) => r.id.startsWith('team:'))).toBe(false);
    expect(byId(none, 'teams.exist').current).toBeNull();
  });

  test('needle contexts: Save writes null when every context is checked, else the checked ids in context order', () => {
    const g = graph([orders]);
    g.inputs.contexts = [{ id: 'c1', name: 'Sales', description: null }, { id: 'c2', name: 'Marketing', description: null }];
    const m = byId(buildRows({ ...input(filled), graph: g }), 'teams.exist').multi!;
    const run = (paths: string[], from = filled) => { const a = m.action(paths); return a?.kind === 'set' ? a.next(from).needleContexts : a; };
    expect(run(['c2', 'c1'], { ...filled, needleContexts: ['c1'] })).toBeNull();
    expect(run(['c2'])).toEqual(['c2']);
    expect(run([])).toEqual([]);
    expect(m.action(['ghost'])).toBeUndefined();
  });

  test('a saved threshold recommends itself, a custom one becomes an option', () => {
    const at = (n: number) => byId(buildRows(input({ ...EMPTY_SETUP, thresholdPct: n })), 'threshold');
    expect(rec(at(25))).toBe('threshold:25');
    expect(at(25).options.filter((o) => o.id === 'threshold:25')).toHaveLength(1);
    expect(at(12).options.map((o) => o.id)[0]).toBe('threshold:12');
    expect(at(12).options[0]!.label).toBe('12%');
    expect(rec(at(12))).toBe('threshold:12');
    expect(rec(byId(buildRows(input(EMPTY_SETUP)), 'threshold'))).toBe('threshold:20');
  });

  test('housekeeping: the AI credential and a saved threshold', () => {
    const a = buildRows(input(EMPTY_SETUP));
    expect(byId(a, 'ai.credential')).toMatchObject({ state: 'open', severity: 'warning' });
    expect(byId(a, 'ai.credential').options[0]!.action).toEqual({ kind: 'open', path: '/ui/p1/plugins' });
    expect(buildRows(input(EMPTY_SETUP, [orders], { hasAi: true })).find((r) => r.id === 'ai.credential')!.state).toBe('done');
    const t = byId(a, 'threshold');
    expect(t.options.map((o) => o.id)).toEqual(expect.arrayContaining(['threshold:10', 'threshold:15', 'threshold:20', 'threshold:25', 'threshold:30']));
    expect(rec(t)).toBe('threshold:20');
    expect(t.state).toBe('open');
    expect(byId(buildRows(input(filled)), 'threshold').state).toBe('done');
  });

  test('the AI pick marks the row pending while it runs, and no Data Marts leaves only the open-the-list option on goal rows', () => {
    expect(byId(buildRows(input(EMPTY_SETUP, [orders], { aiPending: new Set(['goal.metric']) })), 'goal.metric').aiPending).toBe(true);
    const none = byId(buildRows(input(EMPTY_SETUP, [])), 'goal.metric').options;
    expect(none).toEqual([{ id: 'none', label: 'Not available yet: add a Data Mart with a number field', recommended: true, action: { kind: 'open', path: '/ui/p1/data-marts' } }]);
  });

  test('a field option links to its field page, a core option to its Data Mart', () => {
    const rows = buildRows(input(EMPTY_SETUP, [orders]));
    expect(byId(rows, 'goal.metric').options.find((o) => o.id === 'field:orders:revenue')!.link).toBe('/ui/p1/data-marts/orders/data-setup?field=revenue');
    expect(byId(rows, 'goal.date').options[0]!.link).toMatch(/^\/ui\/p1\/data-marts\/orders\/data-setup\?field=/);
    expect(byId(buildRows(input({ ...EMPTY_SETUP, coreClasses: ['orders'] }, [orders, customers])), 'core.classes').multi!.items.find((i) => i.path === 'orders')!.link).toBe('/ui/p1/data-marts/orders/data-setup');
  });
});

describe('fix round 1', () => {
  const sev = (rows: ReturnType<typeof buildRows>, id: string) => byId(rows, id);

  test('a broken plan row is a non-dismissable warning', () => {
    const g = graph([orders]);
    g.inputs.contexts = [{ id: 'c1', name: 'Sales', description: null }];
    const plan = { martId: 'orders', measure: { field: 'gone_plan', fn: 'SUM' as const }, dateField: 'date', shape: 'daily' as const };
    const s: ProjectSettingsV5 = { ...filled, contexts: { c1: { metric: null, plan } } };
    expect(sev(buildRows({ ...input(s), graph: g }), 'team:c1.plan')).toMatchObject({ state: 'broken', severity: 'warning', dismissable: false });
    const m: ProjectSettingsV5 = { ...filled, classes: { orders: { keyMetricId: null, shown: [{ martId: 'orders', measure: { field: 'revenue', fn: 'SUM' }, dateField: 'date', kind: 'flow', alias: 'revenue' }] } }, plans: { 'orders:revenue:SUM': plan } };
    expect(sev(buildRows(input(m)), 'metric:orders:revenue:SUM.plan')).toMatchObject({ state: 'broken', severity: 'warning', dismissable: false });
  });

  test('a gone goal field gives exactly one broken row, and the goal rows stay blockers', () => {
    const s: ProjectSettingsV5 = { ...filled, goal: { ...goal, measure: { field: 'revenue_old', fn: 'SUM' } } };
    const broken = buildRows(input(s)).filter((r) => r.state === 'broken');
    expect(broken.map((r) => r.id)).toEqual(['goal.metric']);
    expect(broken[0]!.severity).toBe('error');
  });

  test('a gone plan field gives one broken row, not the shape row too', () => {
    const plan = { martId: 'orders', measure: { field: 'gone_plan', fn: 'SUM' as const }, dateField: 'date', shape: 'daily' as const };
    const broken = buildRows(input({ ...filled, goal: { ...goal, plan } })).filter((r) => r.state === 'broken');
    expect(broken.map((r) => r.id)).toEqual(['goal.plan']);
  });

  test('the append snippet escapes Markdown in aliases and ids', () => {
    const s: ProjectSettingsV5 = { ...filled, goal: { ...goal, alias: 'Rev | net [x]\nnew' } };
    const a = byId(buildRows(input(s)), 'goal.description').options[0]!.action;
    if (a.kind !== 'append') throw new Error();
    expect(a.text).toContain('| Rev \\| net \\[x\\] new |');
    expect(a.text).toContain('[Orders · Rev \\| net \\[x\\] new](/ui/p1/data-marts/orders/data-setup?field=revenue)');
  });

  test('none labels name the cause', () => {
    const noDate = node('orders', [f('order_id', 'STRING', { isPrimaryKey: true }), f('revenue', 'NUMERIC')], 'order_id');
    expect(byId(buildRows(input({ ...filled, goal: { ...goal, dateField: null } }, [noDate])), 'goal.date').options[0]!.label).toBe('Not available yet: add a date field to Orders');
    const g = graph([]); g.failed.set('orders', 'HTTP 500');
    g.inputs.marts = [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }];
    expect(byId(buildRows({ ...input(filled, []), graph: g }), 'goal.date').options[0]!.label).toBe("Not available yet: Orders couldn't be read");
  });

  test('dismissed never closes an error-severity row', () => {
    const a = buildRows(input({ ...EMPTY_SETUP, dismissed: ['goal.metric', 'goal.date', 'goal.plan'] }));
    expect(byId(a, 'goal.metric').state).toBe('open');
    expect(byId(a, 'goal.plan').state).toBe('done');
  });

  test('a saved ratio whose metrics are gone is broken, a warning', () => {
    const s: ProjectSettingsV5 = { ...filled, ratios: [{ id: 'ratio:x/y', name: 'X per Y', numerator: 'x', denominator: 'y', format: 'number' }] };
    expect(byId(buildRows(input(s)), 'ratio:x/y')).toMatchObject({ state: 'broken', severity: 'warning', dismissable: false });
  });
});

describe('review fixes', () => {
  const rows = (s: ProjectSettingsV5, nodes: MartNode[], over: Partial<RowsInput> = {}) => buildRows(input(s, nodes, over));
  const ctxMetric = { martId: 'customers', measure: { field: 'ltv', fn: 'SUM' as const }, dateField: 'created_at', kind: 'flow' as const, alias: 'LTV' };

  test('a broken saved ratio recommends removing it', () => {
    const s = { ...filled, ratios: [{ id: 'gone', name: 'Gone ratio', numerator: 'a', denominator: 'b', format: 'number' as const }] };
    const r = byId(rows(s, [linked(), customers]), 'gone');
    expect(r.state).toBe('broken');
    expect(rec(r)).toBe('ratio:remove');
  });

  test('a passed data check shows OK', () => {
    const a = rows(filled, [linked(), customers]);
    for (const id of ['check.goal.access', 'check.goal.pk', 'check.access']) expect(byId(a, id), id).toMatchObject({ state: 'done', current: 'OK' });
  });

  test('a viewer centered on a context number sees the goal access check as done', () => {
    const g = graph([customers]);
    g.inputs.marts.push({ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' });
    const s = { ...filled, contexts: { c1: { metric: ctxMetric, plan: null } } };
    const d = deriveModel(s, g);
    expect(d.ok).toBe(true);
    const r = byId(buildRows({ ...input(s), graph: g, model: d.ok ? d.model : null }), 'check.goal.access');
    expect(r).toMatchObject({ state: 'done', current: 'Using LTV critical number' });
  });

  test('without a saved update a kept custom threshold shows its value; the default stays Not set', () => {
    expect(byId(buildRows(input({ ...EMPTY_SETUP, thresholdPct: 40 })), 'threshold')).toMatchObject({ state: 'done', current: '40%' });
    expect(byId(buildRows(input(EMPTY_SETUP)), 'threshold')).toMatchObject({ state: 'open', current: null });
  });

  test('a Data Mart id is URL-encoded in the page link', () => {
    const odd = node('a b/c', [f('order_id', 'STRING', { isPrimaryKey: true })], 'order_id');
    const r = byId(buildRows(input({ ...filled, goal: { ...goal, martId: 'a b/c' } }, [odd])), 'check.goal.access');
    expect(r.options[0]!.action).toEqual({ kind: 'open', path: '/ui/p1/data-marts/a%20b%2Fc/data-setup' });
  });

  test('the recommended critical number follows the description and prefers a Data Mart that can center the canvas', () => {
    const id = '0f0e0d0c-0b0a-4908-8706-050403020100';
    const two = node(id, [f('order_id', 'STRING', { isPrimaryKey: true }), f('date', 'DATE'), f('revenue', 'NUMERIC'), f('profit', 'NUMERIC')], 'order_id');
    const g = graph([two]);
    g.inputs.projectDescription = `| Role | Metric | Plan | Fact |\n|---|---|---|---|\n| Critical number | Profit | | [Profit](/ui/p1/data-marts/${id}/data-setup?field=profit) |`;
    expect(rec(byId(buildRows({ ...input(EMPTY_SETUP, [two]), graph: g }), 'goal.metric'))).toBe(`field:${id}:profit`);
    const loose = node('loose', [f('revenue', 'NUMERIC')]);
    expect(rec(byId(buildRows(input(EMPTY_SETUP, [loose, orders])), 'goal.metric'))).toBe('field:orders:revenue');
  });
});

describe('a plan named by the description', () => {
  const OID = '0f0e0d0c-0b0a-4908-8706-050403020100';
  const PID = '1a1b1c1d-2a2b-4c2d-8e3e-3f3f3f3f3f3f';
  const retail = { ...node('retail', [f('order_id', 'STRING', { isPrimaryKey: true }), f('date', 'DATE'), f('retail_net_sales', 'NUMERIC')], 'order_id'), id: OID, title: 'Orders' };
  const planMart = { ...node('planmart', [f('retail_net_sales_month', 'NUMERIC'), f('month', 'DATE'), f('reporting_date', 'DATE'), f('other_amount', 'NUMERIC')]), id: PID, title: 'Plan Data_Revenue' };
  const table = (planCell: string) => `| Role | Metric | Plan | Fact |\n|---|---|---|---|\n| Critical number | Retail Net Sales | ${planCell} | [Orders · Retail Net Sales](https://app.owox.com/ui/p1/data-marts/${OID}/data-setup?field=retail_net_sales) |`;
  const plan = (cell: string) => {
    const g = graph([retail, planMart]);
    g.inputs.projectDescription = table(cell);
    return buildRows({ ...input(EMPTY_SETUP, [retail, planMart]), graph: g }).find((r) => r.id === 'goal.plan')!;
  };
  const link = (text: string, field: string) => `[${text}](https://app.owox.com/ui/p1/data-marts/${PID}/data-setup?field=${field})`;

  test('a plan-titled Data Mart is offered, the named field first', () => {
    const p = plan(link('Plan Data_Revenue · retail_net_sales_month', 'retail_net_sales_month'));
    expect(p.options[0]).toMatchObject({ id: `field:${PID}:retail_net_sales_month`, label: 'Plan Data_Revenue · retail_net_sales_month', recommended: true });
    expect(p.options.some((o) => o.id === 'none')).toBe(true);
    const a = p.options[0]!.action;
    if (a.kind !== 'set') throw new Error();
    expect(a.next(EMPTY_SETUP).goal!.plan).toMatchObject({ martId: PID, dateField: 'reporting_date' });
  });

  test('without a description, the fields of a plan-titled Data Mart are still offered', () => {
    const rows = buildRows(input(EMPTY_SETUP, [retail, planMart]));
    expect(rows.find((r) => r.id === 'goal.plan')!.options.map((o) => o.id)).toContain(`field:${PID}:retail_net_sales_month`);
  });

  test('a "date field:" link in the Plan cell sets the plan date', () => {
    const p = plan(`${link('Plan Data_Revenue · retail_net_sales_month', 'retail_net_sales_month')}, date field: ${link('Plan Data_Revenue · Reporting Date', 'reporting_date')}`);
    const a = p.options[0]!.action;
    if (a.kind !== 'set') throw new Error();
    expect(a.next(EMPTY_SETUP).goal!.plan).toMatchObject({ martId: PID, measure: { field: 'retail_net_sales_month' }, dateField: 'reporting_date' });
  });

  test('a keyless plan-titled Data Mart is never the recommended critical number', () => {
    const m = buildRows(input(EMPTY_SETUP, [retail, planMart])).find((r) => r.id === 'goal.metric')!;
    expect(m.options.find((o) => o.recommended)!.id.includes(PID)).toBe(false);
    expect(m.options.filter((o) => o.id.includes(PID)).length).toBeGreaterThan(0);
    expect(m.options.findIndex((o) => o.id.includes(PID))).toBeGreaterThan(m.options.findIndex((o) => o.id.includes(OID)));
  });

  test('a keyed "Subscription Plans" Data Mart can be the critical number when the description names it, and its field is not its own plan', () => {
    const subs = { ...node('subs', [f('sub_id', 'STRING', { isPrimaryKey: true }), f('date', 'DATE'), f('mrr', 'NUMERIC')], 'sub_id'), id: OID, title: 'Subscription Plans' };
    const g = graph([subs, planMart]);
    g.inputs.projectDescription = `| Role | Metric | Plan | Fact |\n|---|---|---|---|\n| Critical number | MRR | | [Subscription Plans · mrr](https://app.owox.com/ui/p1/data-marts/${OID}/data-setup?field=mrr) |`;
    const rows = buildRows({ ...input(EMPTY_SETUP, [subs, planMart]), graph: g });
    expect(rows.find((r) => r.id === 'goal.metric')!.options.find((o) => o.recommended)!.id).toBe(`field:${OID}:mrr`);
    expect(rows.find((r) => r.id === 'goal.plan')!.options.some((o) => o.id === `field:${OID}:mrr`)).toBe(false);
  });

  test('the line Setup writes names the plan date, and reading it back gives the same plan', () => {
    const settings = { ...EMPTY_SETUP, updatedAt: 't', goal: { martId: OID, measure: { field: 'retail_net_sales', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Retail Net Sales', plan: { martId: PID, measure: { field: 'retail_net_sales_month', fn: 'SUM' as const }, dateField: 'reporting_date', shape: 'daily' as const } } };
    const text = (byId(buildRows(input(settings, [retail, planMart])), 'goal.description').options[0]!.action as { text: string }).text;
    expect(text).toContain('date field: [Plan Data_Revenue · reporting_date]');
    const g = graph([retail, planMart]);
    g.inputs.projectDescription = text;
    const a = buildRows({ ...input(EMPTY_SETUP, [retail, planMart]), graph: g }).find((r) => r.id === 'goal.plan')!.options[0]!.action;
    if (a.kind !== 'set') throw new Error();
    expect(a.next(EMPTY_SETUP).goal!.plan).toMatchObject({ measure: { field: 'retail_net_sales_month' }, dateField: 'reporting_date' });
  });

  test('the shape row appears once the description names a plan', () => {
    const g = graph([retail, planMart]);
    g.inputs.projectDescription = table(link('Plan Data_Revenue · retail_net_sales_month', 'retail_net_sales_month'));
    expect(buildRows({ ...input(EMPTY_SETUP, [retail, planMart]), graph: g }).some((r) => r.id === 'goal.shape')).toBe(true);
  });
});

describe('Data Mart icon and field descriptions on rows', () => {
  const described = node('orders', [f('order_id', 'STRING', { isPrimaryKey: true }), f('date', 'DATE'), f('revenue', 'NUMERIC', { description: 'Net of refunds' }), f('revenue_plan', 'NUMERIC')], 'order_id');
  const rows = (s = filled) => buildRows(input(s, [described]));

  test('a set row names the Data Mart of its current field; an unset or non-field row does not', () => {
    const r = rows();
    expect(byId(r, 'goal.metric')).toMatchObject({ current: 'Orders · revenue', currentMartId: 'orders', currentDescription: 'Net of refunds' });
    expect(byId(r, 'goal.date').currentMartId).toBe('orders');
    expect(byId(r, 'goal.date').currentDescription).toBeUndefined();
    expect(byId(r, 'goal.aggregation').currentMartId).toBeUndefined();
    expect(byId(rows(EMPTY_SETUP), 'goal.metric').currentMartId).toBeUndefined();
  });

  test('the option of a field carries its description, and none without one', () => {
    const opts = byId(rows(EMPTY_SETUP), 'goal.metric').options;
    expect(opts.find((o) => o.id === 'field:orders:revenue')!.description).toBe('Net of refunds');
    expect(opts.find((o) => o.id === 'field:orders:revenue_plan')?.description).toBeUndefined();
  });
});

describe('the numbers on the card are checkboxes', () => {
  const two = node('orders', [f('order_id', 'STRING', { isPrimaryKey: true }), f('date', 'DATE'), f('revenue', 'NUMERIC'), f('items', 'NUMERIC'), f('tax', 'NUMERIC'), f('tips', 'NUMERIC'), f('fees', 'NUMERIC')], 'order_id');
  const choice = (field: string) => ({ martId: 'orders', measure: { field, fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: field });
  const shownRow = (s: ProjectSettingsV5 = filled) => byId(buildRows(input(s, [two])), 'class:orders.shown');
  const apply = (r: ReturnType<typeof shownRow>, paths: string[], s: ProjectSettingsV5 = filled) => { const a = r.multi!.action(paths); if (a?.kind !== 'set') throw new Error('no action'); return a.next(s); };

  test('every numeric field but the key is a box, recommended first; the saved set is checked; at most 3', () => {
    const r = shownRow({ ...filled, classes: { orders: { keyMetricId: null, shown: [choice('tax')] } } });
    expect(r.multi!.items.map((i) => i.path)).toEqual(expect.arrayContaining(['items', 'tax', 'tips', 'fees']));
    expect(r.multi!.items.slice(0, 3).every((i) => i.recommended)).toBe(true);
    expect(r.multi!.checked).toEqual(['tax']);
    expect(r.multi!.max).toBe(3);
    expect(r.multi!.action(['items', 'tax', 'tips', 'fees'])).toBeUndefined();
    expect(r.multi!.action(['nope'])).toBeUndefined();
  });

  test('a set writes the checked fields in order, no change when it equals the saved set', () => {
    const r = shownRow();
    expect(apply(r, ['tips', 'items']).classes.orders!.shown.map((c) => c.measure.field)).toEqual(['tips', 'items']);
    expect(apply(r, []).classes.orders?.shown ?? []).toEqual([]);
    const saved = { ...filled, classes: { orders: { keyMetricId: null, shown: [choice('items'), choice('tax')] } } };
    expect(apply(shownRow(saved), ['tax', 'items'], saved)).toBe(saved);
  });
});

test('a class group carries the Data Mart page link and its description, for the (?) and link icon on its label', () => {
  const g = graph([orders]);
  g.inputs.marts[0] = { ...g.inputs.marts[0]!, description: 'Every **order**' };
  const s = { ...EMPTY_SETUP, goal, updatedAt: 't' };
  const d = deriveModel(s, g);
  const rows = buildRows({ settings: s, graph: g, model: d.ok ? d.model : null, legacyCore: [], projectId: 'p1', hasAi: false, ai: {}, aiPending: new Set() }).filter((r) => r.groupId === 'orders');
  expect(rows.length).toBeGreaterThan(1);
  for (const r of rows) expect(r).toMatchObject({ groupLink: '/ui/p1/data-marts/orders/data-setup', groupDescription: 'Every **order**' });
});
