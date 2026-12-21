import { describe, expect, it } from 'vitest';
import type { MetricDef, Model } from '../types';
import type { Blendable, MartDetail } from '../owox/sources';
import type { FlowSettings } from '../value-flow/types';
import { addOptions, addProblem, arrange, defaultShown, flowBlocker, removeProblem, resolveShown, type ShownCtx } from './shown';

const NAMES: Record<string, string> = { ads: 'Ad campaigns', emails: 'Emails', visitors: 'Visitors', users: 'Users', revenue: 'Revenue', partners: 'Partners', tickets: 'Support tickets' };
const LINKS: [string, string][] = [['ads', 'visitors'], ['emails', 'visitors'], ['visitors', 'users'], ['users', 'revenue'], ['partners', 'revenue']];

const flowOf = (ids: string[], links: [string, string][]): FlowSettings => ({
  classes: ids.map((id, order) => ({ id, name: NAMES[id] ?? id, entityMartId: id, order, metrics: [{ id: `${id}:id:COUNT_DISTINCT`, name: id, fact: { martId: id, measure: { field: 'id', fn: 'COUNT_DISTINCT' }, dateField: 'date', kind: 'flow', alias: id }, recommended: false }], dimensions: [] })),
  links: links.map(([a, b], i) => ({ id: `l${i}`, from: { classId: a, metricId: null }, to: { classId: b, metricId: null }, name: '' })),
}) as unknown as FlowSettings;

const metricOf = (id: string): MetricDef => ({
  id: `${id}:id:COUNT_DISTINCT`, martId: id, alias: NAMES[id] ?? id, measure: { field: 'id', fn: 'COUNT_DISTINCT' }, kind: 'flow', dateField: 'date', role: 'unique', source: 'schema',
  isUniqueCount: true, plan: null, shown: true, format: 'number', currency: null, forecast: null,
});
const modelOf = (ids: string[], bare: string[] = []): Model => ({
  version: 3, inputHash: 'h', builtAt: '', builtBy: '', editedAt: null, editedBy: null,
  goal: { classId: 'revenue', metricId: 'x', goalMartId: 'revenue', viaFallback: false },
  classes: ids.map((id) => ({ id, martId: id, title: NAMES[id] ?? id, contexts: [], depth: 1, keyMetricId: null, metricIds: bare.includes(id) ? [] : [metricOf(id).id], shown: true, core: false, inbound: 0 })),
  edges: [], metrics: ids.filter((id) => !bare.includes(id)).map(metricOf),
}) as unknown as Model;

const blend = (pairs: [string, string][]): Map<string, Blendable> => {
  const out = new Map<string, Blendable>();
  for (const [from, to] of pairs) {
    const b = out.get(from) ?? { availableSources: [], mainUniqueCountKeyFields: [], blendedFields: [] };
    out.set(from, { ...b, availableSources: [...b.availableSources, { aliasPath: to, dataMartId: to, title: to, isAccessibleForReporting: true }] });
  }
  return out;
};
const JOINS: [string, string][] = [['visitors', 'ads'], ['visitors', 'emails'], ['users', 'visitors'], ['revenue', 'users'], ['revenue', 'visitors'], ['revenue', 'partners']];

const IDS = ['ads', 'emails', 'visitors', 'users', 'revenue', 'partners', 'tickets'];
const goal = { martId: 'revenue', measure: { field: 'id', fn: 'COUNT_DISTINCT' }, dateField: 'date', kind: 'flow', alias: 'revenue', plan: null } as unknown as ShownCtx['goal'];
const detailsOf = (ids: string[]) => new Map<string, MartDetail>(ids.map((id) => [id, { id, title: id, fields: [] } as unknown as MartDetail]));
const ctx: ShownCtx = { flow: flowOf(IDS, LINKS), goal, model: modelOf(IDS), visibleIds: null, details: detailsOf(IDS), blendables: blend(JOINS) };

describe('shown classes', () => {
  it('the default is the first branch to a leaf', () => { expect(defaultShown(ctx)).toEqual(['revenue', 'users', 'visitors', 'ads']); });
  it('the default stops at a class that can not join the one it leads to', () => {
    expect(defaultShown({ ...ctx, blendables: blend(JOINS.filter(([, b]) => b !== 'ads')) })).toEqual(['revenue', 'users', 'visitors']);
  });
  it('arrange counts columns among the shown classes only', () => {
    expect(arrange(['revenue', 'visitors', 'partners', 'emails'], ctx)).toEqual({ ids: ['emails', 'visitors', 'partners', 'revenue'], parent: [1, 3, 3, null], col: [0, 1, 1, 2] });
  });
  it('a middle class may be absent', () => {
    expect(removeProblem(['revenue', 'users', 'visitors'], 'users', ctx)).toBeNull();
    expect(arrange(['revenue', 'visitors'], ctx).parent).toEqual([1, null]);
  });
  it('refuses a removal that leaves a pair with no relationship', () => {
    expect(removeProblem(['revenue', 'users', 'visitors', 'ads'], 'visitors', ctx)).toBe("Ad campaigns and Users have no relationship, so the funnel can't join them");
  });
  it('names the class that would connect an added one', () => {
    expect(addProblem(['revenue', 'users'], 'ads', ctx)).toBe('Ad campaigns and Users have no relationship. Show Visitors to connect them');
  });
  it('says the flow can not join them when no class between would help', () => {
    expect(addProblem(['revenue', 'users', 'visitors'], 'ads', { ...ctx, blendables: blend(JOINS.filter(([, b]) => b !== 'ads')) })).toBe("Ad campaigns and Visitors have no relationship, so the funnel can't join them");
  });
  it('refuses a ninth class', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `c${i + 1}`);
    const wide: ShownCtx = { ...ctx, flow: flowOf(ids, ids.slice(0, -1).map((id, i) => [id, ids[i + 1]!])), goal: { ...goal!, martId: 'c9', measure: goal!.measure }, model: modelOf(ids), details: detailsOf(ids), blendables: undefined };
    expect(addProblem(ids.slice(1), 'c1', wide)).toBe('A funnel takes up to 8 classes');
  });
  it('a class whose only addable metric is in Settings but not on the card can be a step', () => {
    const sumFact = { martId: 'visitors', measure: { field: 'sessions', fn: 'SUM' }, dateField: 'date', kind: 'flow', alias: 'Sessions' };
    const flow = { ...ctx.flow, classes: ctx.flow.classes.map((c) => (c.id === 'visitors' ? { ...c, metrics: [{ id: 'visitors:sessions:SUM', name: 'Sessions', fact: sumFact, recommended: false }] } : c)) } as unknown as FlowSettings;
    const details = new Map(ctx.details!).set('visitors', { id: 'visitors', title: 'visitors', fields: [{ name: 'sessions', type: 'FLOAT', isPrimaryKey: false }, { name: 'date', type: 'DATE', isPrimaryKey: false }] } as unknown as MartDetail);
    expect(addProblem(['revenue', 'users'], 'visitors', { ...ctx, flow, details, model: modelOf(IDS, ['visitors']) })).toBeNull();
  });
  it('refuses the last removal', () => { expect(removeProblem(['revenue', 'users'], 'users', ctx)).toBe('A funnel needs 2 or more classes'); });
  it('refuses a class that can not be a step, in order', () => {
    expect(addProblem(['revenue', 'users'], 'tickets', ctx)).toBe("Support tickets isn't in the tree");
    expect(addProblem(['revenue', 'users'], 'visitors', { ...ctx, model: modelOf(IDS.filter((x) => x !== 'visitors')) })).toBe("Visitors isn't on the canvas");
    expect(addProblem(['revenue', 'users'], 'visitors', { ...ctx, visibleIds: new Set(IDS.filter((x) => x !== 'visitors')) })).toBe("You don't have access to Visitors");
    expect(addProblem(['revenue', 'users'], 'visitors', { ...ctx, details: detailsOf(IDS.filter((x) => x !== 'visitors')) })).toBe("You don't have access to Visitors");
    const noMetrics = { ...ctx.flow, classes: ctx.flow.classes.map((c) => (c.id === 'visitors' ? { ...c, metrics: [] } : c)) };
    expect(addProblem(['revenue', 'users'], 'visitors', { ...ctx, flow: noMetrics, model: modelOf(IDS, ['visitors']) })).toBe('Visitors has no metric a funnel can add up');
  });
  it('addOptions lists the tree in board order with depth, never unplaced classes', () => {
    expect(addOptions(['revenue', 'users'], ctx).map((o) => [o.name, o.depth])).toEqual([['Visitors', 2], ['Ad campaigns', 3], ['Emails', 3], ['Partners', 1]]);
    expect(addOptions(['revenue', 'users'], ctx).map((o) => o.problem)).toEqual([null, 'Ad campaigns and Users have no relationship. Show Visitors to connect them', 'Emails and Users have no relationship. Show Visitors to connect them', null]);
  });
  const noAdsJoin: ShownCtx = { ...ctx, blendables: blend(JOINS.filter(([, b]) => b !== 'ads')) };
  it('a saved list keeps what still holds and names what dropped', () => {
    expect(resolveShown(['visitors', 'gone', 'tickets', 'ads', 'users'], noAdsJoin)).toEqual({ ids: ['revenue', 'visitors', 'users'], dropped: ['Support tickets', 'Ad campaigns'] });
  });
  it('names a saved Data Mart that no class of the flow holds when the model still has it, and skips one the model lacks', () => {
    const flow = { ...ctx.flow, classes: ctx.flow.classes.filter((c) => c.id !== 'tickets'), links: ctx.flow.links };
    expect(resolveShown(['visitors', 'tickets', 'users'], { ...ctx, flow })).toEqual({ ids: ['revenue', 'visitors', 'users'], dropped: ['Support tickets'] });
    expect(resolveShown(['visitors', 'nowhere', 'users'], { ...ctx, flow }).dropped).toEqual([]);
  });
  it('a saved list with one class left falls back to the default', () => {
    expect(resolveShown(['gone'], ctx).ids).toEqual(defaultShown(ctx));
    expect(resolveShown(null, ctx)).toEqual({ ids: defaultShown(ctx), dropped: [] });
  });
  it('flowBlocker names what is missing', () => {
    expect(flowBlocker({ range: false, ctx })).toBe('Pick a date range to see a funnel');
    expect(flowBlocker({ range: true, ctx: null })).toBe("An admin hasn't set up the funnel yet");
    expect(flowBlocker({ range: true, ctx: { ...ctx, goal: null } })).toBe('The funnel has no goal yet. An admin sets the critical number in Setup.');
    const onlyRevenue: ShownCtx = { ...ctx, flow: flowOf(['revenue'], []) };
    expect(flowBlocker({ range: true, ctx: onlyRevenue })).toBe('Nothing leads to Revenue yet');
    const hiddenRevenue: ShownCtx = { ...ctx, visibleIds: new Set(IDS.filter((x) => x !== 'revenue')) };
    expect(flowBlocker({ range: true, ctx: hiddenRevenue })).toBe("You don't have access to Revenue");
    const noUsersMetrics = { ...ctx.flow, classes: ctx.flow.classes.map((c) => (c.id === 'users' ? { ...c, metrics: [] } : c)) };
    expect(flowBlocker({ range: true, ctx: { ...ctx, flow: noUsersMetrics, model: modelOf(IDS, ['users']) } })).toBe('Users has no metric a funnel can add up');
    expect(flowBlocker({ range: true, ctx: { ...ctx, blendables: new Map() } })).toBe("Users and Revenue have no relationship, so the funnel can't join them");
    expect(flowBlocker({ range: true, ctx })).toBeNull();
  });
  it('a class whose only Settings metric is on a missing field and that has no count is not a step', () => {
    const deadMetric = { id: 'users:gone:SUM', name: 'Gone', fact: { martId: 'users', measure: { field: 'gone', fn: 'SUM' }, dateField: 'date', kind: 'flow', alias: 'gone' }, recommended: true };
    const flow = { ...ctx.flow, classes: ctx.flow.classes.map((c) => (c.id === 'users' ? { ...c, metrics: [deadMetric] } : c)) } as unknown as FlowSettings;
    expect(flowBlocker({ range: true, ctx: { ...ctx, flow, model: modelOf(IDS, ['users']) } })).toBe('Users has no metric a funnel can add up');
  });
  it('skips the schema checks until details and blendables load', () => {
    expect(flowBlocker({ range: true, ctx: { ...ctx, details: undefined, blendables: undefined } })).toBeNull();
  });
});
