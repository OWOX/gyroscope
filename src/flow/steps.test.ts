import type { Model } from '../types';
import { defaultMetric, flowBlocker, metricOptions, readingOrder, resolveStep, stackOptions, stepMetricId, stepOrder } from './steps';
import { blendables, details, KEY_METRIC_OF_ORDERS, model, modelWith7 } from './fixtures.test-util';

describe('stepOrder', () => {
  it('moves the top selected card to the end and keeps reading order for the rest', () => {
    expect(readingOrder(model)).toEqual(['O', 'S', 'C']);
    expect(stepOrder(model, ['S', 'O'])).toEqual(['S', 'O']);
    expect(stepOrder(model, ['O', 'S'])).toEqual(['S', 'O']);
  });
  it('drops ids that are not classes', () => { expect(stepOrder(model, ['gone', 'O', 'S'])).toEqual(['S', 'O']); });
});

describe('metrics', () => {
  it('offers the card\'s own metrics a flow can add up, in card order, named as the card names them', () => {
    const o = metricOptions('O', model, details.get('O'));
    expect(o.offered.map((x) => [x.id, x.metric.kind, x.label])).toEqual([['O:revenue:SUM', 'metric', 'Revenue'], ['O:id:COUNT_DISTINCT', 'uniqueCount', 'Count']]);
    expect(o.offered[0]?.hint).toBe('Gross revenue');
    expect(metricOptions('S', model, details.get('S')).offered.map((x) => [x.metric.kind, x.label])).toEqual([['uniqueCount', 'Count']]);
    expect(metricOptions('C', model, details.get('C'))).toEqual({ offered: [], others: [{ id: 'C:score:AVG', label: 'score' }] });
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

describe('flowBlocker', () => {
  const base = { range: true, selected: ['O', 'S'], model, visibleIds: null, details, blendables };
  it('passes a valid flow', () => { expect(flowBlocker(base)).toBeNull(); });
  it('gives the first failing reason, in order', () => {
    expect(flowBlocker({ ...base, range: false, selected: [] })).toBe('Pick a date range to see a flow');
    expect(flowBlocker({ ...base, selected: ['O'] })).toBe('Select 2 or more cards to see a flow');
    expect(flowBlocker({ ...base, selected: ['O', 'S', 'C', 'x1', 'x2', 'x3', 'x4'], model: modelWith7 })).toBe('A flow takes up to 6 cards');
    expect(flowBlocker({ ...base, visibleIds: new Set(['O']) })).toBe("You don't have access to Sessions");
    expect(flowBlocker({ ...base, selected: ['O', 'C'], blendables: new Map([...blendables, ['O', { availableSources: [{ aliasPath: 'c', dataMartId: 'C', title: 'Customers', isAccessibleForReporting: true }], mainUniqueCountKeyFields: [] }]]) })).toBe('Customers has no metric a flow can add up');
    expect(flowBlocker({ ...base, blendables: new Map() })).toBe("Sessions and Orders have no relationship, so the flow can't join them");
  });
  it('blocks a selected card whose details did not load, as no access', () => {
    expect(flowBlocker({ ...base, details: new Map([...details].filter(([id]) => id !== 'S')) })).toBe("You don't have access to Sessions");
  });
  it('skips the schema checks until details and blendables load', () => {
    expect(flowBlocker({ ...base, details: undefined, blendables: undefined })).toBeNull();
  });
  it('counts a selected card that a chip hides', () => { expect(flowBlocker({ ...base, selected: ['O', 'S'] })).toBeNull(); });
});
