import { defaultMetric, flowBlocker, metricOptions, readingOrder, resolveStep, stackOptions, stepOrder } from './steps';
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
  it('offers Count unique, then Sum and Count unique metrics, the rest dimmed', () => {
    const o = metricOptions('O', model, details.get('O'));
    expect(o.offered.map((x) => x.label)).toEqual(['Count unique', 'Sum of Revenue']);
    expect(o.offered[1]?.hint).toBe('Gross revenue');
    expect(metricOptions('C', model, details.get('C'))).toEqual({ offered: [], others: [{ id: 'C:score:AVG', label: 'score' }] });
  });
  it('defaults to the key metric when it adds up, else Count unique, else null', () => {
    expect(defaultMetric('O', model, details.get('O'))).toEqual({ kind: 'metric', metricId: KEY_METRIC_OF_ORDERS });
    expect(defaultMetric('S', model, details.get('S'))).toEqual({ kind: 'uniqueCount' });
    expect(defaultMetric('C', model, details.get('C'))).toBeNull();
  });
  it('names what a value counts', () => {
    expect(resolveStep('S', undefined, model, details.get('S'))!.unit).toBe('Sessions');
    expect(resolveStep('O', undefined, model, details.get('O'))!.unit).toBe('Revenue');
  });
  it('keeps a saved metric that is still offered and takes the date field from the unique count', () => {
    const s = resolveStep('O', { metric: { kind: 'uniqueCount' } }, model, details.get('O'))!;
    expect(s).toMatchObject({ metricLabel: 'Count unique', unit: 'Orders', measure: null, dateField: 'date', martId: 'O' });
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
