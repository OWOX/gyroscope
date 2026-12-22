import type { Model } from '../types';
import type { MartDetail } from '../owox/sources';
import type { FlowClass } from '../value-flow/types';
import { defaultMetric, metricOptions, recommendedStacks, resolveStep, stackOptions, stepMetricId } from './steps';
import { details, KEY_METRIC_OF_ORDERS, model } from './fixtures.test-util';

describe('metrics', () => {
  it('offers the card\'s own metrics a flow can add up, in card order, named as the card names them', () => {
    const o = metricOptions('O', model, details.get('O'));
    expect(o.offered.map((x) => [x.id, x.metric.kind, x.label])).toEqual([['O:revenue:SUM', 'metric', 'Revenue'], ['O:id:COUNT_DISTINCT', 'uniqueCount', 'Count']]);
    expect(o.offered[0]?.hint).toBe('Gross revenue');
    expect(metricOptions('S', model, details.get('S')).offered.map((x) => [x.metric.kind, x.label])).toEqual([['uniqueCount', 'Count']]);
    expect(metricOptions('C', model, details.get('C'))).toEqual({ offered: [], others: [{ id: 'C:score:AVG', label: 'score', hint: 'No Sum or Count unique' }] });
  });
  it('has no Count unique option when the card has no unique-count metric, even with a primary key', () => {
    const noCount = { ...model, classes: model.classes.map((c) => (c.id === 'O' ? { ...c, metricIds: [KEY_METRIC_OF_ORDERS] } : c)) } as Model;
    expect(metricOptions('O', noCount, details.get('O')).offered.map((x) => x.metric.kind)).toEqual(['metric']);
  });
  it('defaults to the key metric when it adds up, else the first one that does in card order, else null', () => {
    expect(defaultMetric('O', model, details.get('O'))).toEqual({ kind: 'metric', metricId: KEY_METRIC_OF_ORDERS });
    expect(defaultMetric('S', model, details.get('S'))).toEqual({ kind: 'uniqueCount' });
    expect(defaultMetric('C', model, details.get('C'))).toBeNull();
    // key metric an AVG: the first SUM in card order wins, though the mart has a primary key
    const avgKey = { ...model, classes: model.classes.map((c) => (c.id === 'O' ? { ...c, keyMetricId: 'O:avg', metricIds: ['O:avg', KEY_METRIC_OF_ORDERS, 'O:id:COUNT_DISTINCT'] } : c)), metrics: [...model.metrics, { ...model.metrics[0]!, id: 'O:avg', measure: { field: 'revenue', fn: 'AVG' } }] } as Model;
    expect(defaultMetric('O', avgKey, details.get('O'))).toEqual({ kind: 'metric', metricId: KEY_METRIC_OF_ORDERS });
    // the key metric is the unique count: it is the default
    const countKey = { ...model, classes: model.classes.map((c) => (c.id === 'O' ? { ...c, keyMetricId: 'O:id:COUNT_DISTINCT' } : c)) } as Model;
    expect(defaultMetric('O', countKey, details.get('O'))).toEqual({ kind: 'uniqueCount' });
  });
  it('maps a step metric to its card metric', () => {
    expect(stepMetricId('O', model, { kind: 'uniqueCount' })).toBe('O:id:COUNT_DISTINCT');
    expect(stepMetricId('O', model, { kind: 'metric', metricId: KEY_METRIC_OF_ORDERS })).toBe(KEY_METRIC_OF_ORDERS);
  });
  it('names what a value counts', () => {
    expect(resolveStep('S', undefined, model, details.get('S'))!.unit).toBe('Sessions');
    expect(resolveStep('O', undefined, model, details.get('O'))!.unit).toBe('Revenue');
  });
  it('labels a step as its card does', () => {
    expect(resolveStep('O', undefined, model, details.get('O'))!.metricLabel).toBe('Revenue');
    expect(resolveStep('O', { metric: { kind: 'uniqueCount' } }, model, details.get('O'))!.metricLabel).toBe('Count');
  });
  it('keeps a saved metric that is still offered and takes the date field from the unique count', () => {
    const s = resolveStep('O', { metric: { kind: 'uniqueCount' } }, model, details.get('O'))!;
    expect(s).toMatchObject({ metricLabel: 'Count', unit: 'Orders', measure: null, dateField: 'date', martId: 'O' });
    expect(resolveStep('O', { metric: { kind: 'metric', metricId: 'gone' } }, model, details.get('O'))!.metric).toEqual({ kind: 'metric', metricId: KEY_METRIC_OF_ORDERS });
    expect(resolveStep('C', undefined, model, details.get('C'))).toBeNull();
  });
});

describe('stackOptions', () => {
  it('lists text and boolean fields, not keys or numbers', () => {
    expect(stackOptions(details.get('O')).map((f) => [f.path, f.boolean])).toEqual([['status', false], ['paid', true]]);
    expect(stackOptions(undefined)).toEqual([]);
  });
  it('drops a saved stack field that is gone, keeps one that exists', () => {
    expect(resolveStep('O', { metric: { kind: 'uniqueCount' }, stack: 'gone' }, model, details.get('O'))!.stack).toBeNull();
    expect(resolveStep('O', { metric: { kind: 'uniqueCount' }, stack: 'status' }, model, details.get('O'))!.stack?.path).toBe('status');
  });
});

describe('class metrics from Settings', () => {
  const countId = 'users:id:COUNT_DISTINCT';
  const revenueId = 'users:revenue:SUM';
  const signupsId = 'users:signups:SUM';
  const rateId = 'users:rate:AVG';
  const spendId = 'ads:spend:SUM';
  const f = (name: string, type: string, extra: object = {}) => ({ name, type, isPrimaryKey: false, ...extra });
  const def = (field: string, fn: 'SUM' | 'COUNT_DISTINCT' | 'AVG', extra: object = {}) => ({
    id: `users:${field}:${fn}`, martId: 'users', alias: field, measure: { field, fn }, kind: 'flow', dateField: 'date', role: 'critical', source: 'project',
    isUniqueCount: false, plan: null, shown: true, format: 'number', currency: null, forecast: null, ...extra,
  });
  const usersModel = {
    ...model,
    classes: [{ id: 'users', martId: 'users', title: 'Users', contexts: [], depth: 1, keyMetricId: revenueId, metricIds: [countId, revenueId], shown: true, core: false, inbound: 0 }],
    metrics: [def('id', 'COUNT_DISTINCT', { id: countId, alias: 'Users', isUniqueCount: true }), def('revenue', 'SUM')],
  } as unknown as Model;
  const usersDetail = { id: 'users', title: 'Users', fields: [f('id', 'STRING', { isPrimaryKey: true }), f('revenue', 'FLOAT', { alias: 'Revenue' }), f('signups', 'FLOAT', { alias: 'Signups', description: 'New accounts' }), f('rate', 'FLOAT'), f('channel', 'STRING'), f('plan', 'STRING'), f('created_at', 'DATE')] } as unknown as MartDetail;
  const fm = (id: string, name: string, martId: string, field: string, fn: string, recommended = false) => ({
    id, name, fact: { martId, measure: { field, fn }, dateField: 'created_at', kind: 'flow', alias: name }, plan: null, forecast: null, format: 'number', currency: null, onCard: false, recommended,
  });
  const cls = {
    id: 'c1', name: 'Users', entityMartId: 'users', order: 0, dimensions: ['channel', 'gone'],
    metrics: [fm(countId, 'Users', 'users', 'id', 'COUNT_DISTINCT'), fm(revenueId, 'Revenue', 'users', 'revenue', 'SUM'), fm(signupsId, 'Signups', 'users', 'signups', 'SUM', true), fm(rateId, 'Rate', 'users', 'rate', 'AVG'), fm(spendId, 'Spend', 'ads', 'spend', 'SUM')],
  } as unknown as FlowClass;
  const title = (id: string) => (id === 'ads' ? 'Ad costs' : id);

  it('lists the count, then every metric of the class from Settings', () => {
    const o = metricOptions('users', usersModel, usersDetail, cls, title);
    expect(o.offered.map((x) => [x.label, x.recommended])).toEqual([['Count', true], ['Revenue', false], ['Signups', true]]);
    expect(o.others).toEqual([{ id: rateId, label: 'Rate', hint: 'No Sum or Count unique' }, { id: spendId, label: 'Spend', hint: 'Read from Ad costs, not available in the funnel yet' }]);
    expect(o.offered[2]!.hint).toBe('New accounts');
  });
  it('puts a metric on a field the Data Mart no longer has among the dimmed ones, never recommended or the default', () => {
    const dead = fm('users:dead:SUM', 'Dead', 'users', 'dead', 'SUM', true);
    const goneDate = { ...fm('users:late:SUM', 'Late', 'users', 'signups', 'SUM', true), fact: { ...fm('x', 'x', 'users', 'signups', 'SUM').fact, dateField: 'old_date' } };
    const withDead = { ...cls, metrics: [dead, goneDate, ...cls.metrics] } as unknown as FlowClass;
    const o = metricOptions('users', usersModel, usersDetail, withDead, title);
    expect(o.offered.map((x) => x.label)).toEqual(['Count', 'Revenue', 'Signups']);
    expect(o.others).toContainEqual({ id: 'users:dead:SUM', label: 'Dead', hint: "dead isn't in users any more" });
    expect(o.others).toContainEqual({ id: 'users:late:SUM', label: 'Late', hint: "old_date isn't in users any more" });
    expect(defaultMetric('users', usersModel, usersDetail, withDead)).toEqual({ kind: 'metric', metricId: signupsId });
    const onlyDead = { ...cls, metrics: [dead] } as unknown as FlowClass;
    expect(defaultMetric('users', usersModel, usersDetail, onlyDead)).toEqual({ kind: 'uniqueCount' });
    expect(resolveStep('users', { metric: { kind: 'metric', metricId: 'users:dead:SUM' } }, usersModel, usersDetail, withDead)!.metric).toEqual({ kind: 'metric', metricId: signupsId });
  });
  it('keeps offering every metric while the Data Mart is not loaded', () => {
    const dead = fm('users:dead:SUM', 'Dead', 'users', 'dead', 'SUM', true);
    const o = metricOptions('users', usersModel, undefined, { ...cls, metrics: [dead] } as unknown as FlowClass, title);
    expect(o.offered.map((x) => x.label)).toEqual(['Count', 'Dead']);
  });
  it('a step defaults to the first recommended metric', () => {
    expect(defaultMetric('users', usersModel, usersDetail, cls)).toEqual({ kind: 'metric', metricId: signupsId });
  });
  it('resolves a step on a metric that is not on the card', () => {
    expect(resolveStep('users', { metric: { kind: 'metric', metricId: signupsId } }, usersModel, usersDetail, cls)).toMatchObject({ measure: { field: 'signups', fn: 'SUM' }, dateField: 'created_at', metricLabel: 'Signups', unit: 'Signups' });
  });
  it('without a flow class it lists the card metrics as before', () => {
    expect(metricOptions('users', usersModel, usersDetail).offered.map((x) => x.label)).toEqual(['Count', 'Revenue']);
  });
  it('recommendedStacks keeps the admin order and drops a field that is gone', () => {
    expect(recommendedStacks(usersDetail, cls).map((x) => x.path)).toEqual(['channel']);
    expect(recommendedStacks(usersDetail, undefined)).toEqual([]);
  });
});
