import type { Model } from '../types';
import { defaultMetric, flowBlocker, metricOptions, resolveStep, stackOptions, stepMetricId, stepOrder } from './steps';
import { blendables, details, flowOf, KEY_METRIC_OF_ORDERS, model, modelWith7 } from './fixtures.test-util';

describe('stepOrder', () => {
  it('follows stage then order and skips classes not on the model', () => {
    const flow = {
      stages: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      classes: [
        { id: 'c1', name: 'Orders', entityMartId: 'O', stageId: 'b', order: 0, metrics: [] },
        { id: 'c2', name: 'Gone', entityMartId: 'gone', stageId: 'a', order: 0, metrics: [] },
        { id: 'c3', name: 'Customers', entityMartId: 'C', stageId: 'b', order: 1, metrics: [] },
        { id: 'c4', name: 'Sessions', entityMartId: 'S', stageId: 'a', order: 1, metrics: [] },
      ],
      links: [],
    };
    expect(stepOrder(model, flow)).toEqual(['S', 'O', 'C']);
  });
  it('is empty without a flow', () => { expect(stepOrder(model, null)).toEqual([]); });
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

const modelWith9 = { ...modelWith7, classes: [...modelWith7.classes, ...['x5', 'x6'].map((id) => ({ ...modelWith7.classes[3]!, id, martId: id, title: id }))] } as Model;

describe('flowBlocker', () => {
  const base = { range: true, flow: flowOf(['S', 'O']), model, visibleIds: null, details, blendables };
  it('passes a valid flow', () => { expect(flowBlocker(base)).toBeNull(); });
  it('gives the first failing reason, in order', () => {
    expect(flowBlocker({ ...base, range: false, flow: null })).toBe('Pick a date range to see a flow');
    expect(flowBlocker({ ...base, flow: flowOf(['O']) })).toBe('The value flow needs 2 or more classes on the canvas');
    expect(flowBlocker({ ...base, flow: flowOf(['O', 'S', 'C', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6']), model: modelWith9 })).toBe('A flow takes up to 8 classes');
    expect(flowBlocker({ ...base, visibleIds: new Set(['O']) })).toBe("You don't have access to Sessions");
    expect(flowBlocker({ ...base, flow: flowOf(['O', 'C']), blendables: new Map([...blendables, ['O', { availableSources: [{ aliasPath: 'c', dataMartId: 'C', title: 'Customers', isAccessibleForReporting: true }], mainUniqueCountKeyFields: [], blendedFields: [] }]]) })).toBe('Customers has no metric a flow can add up');
    expect(flowBlocker({ ...base, blendables: new Map() })).toBe("Sessions and Orders have no relationship, so the flow can't join them");
  });
  it('without a flow names the admin', () => {
    expect(flowBlocker({ ...base, flow: null })).toBe("An admin hasn't set up the value flow yet");
  });
  it('blocks a step whose details did not load, as no access', () => {
    expect(flowBlocker({ ...base, details: new Map([...details].filter(([id]) => id !== 'S')) })).toBe("You don't have access to Sessions");
  });
  it('skips the schema checks until details and blendables load', () => {
    expect(flowBlocker({ ...base, details: undefined, blendables: undefined })).toBeNull();
  });
});
