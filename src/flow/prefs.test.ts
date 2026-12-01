import { addRule, cleanFlowPrefs, clearSelected, isCollapsed, loadFlowPrefs, readFlowPrefs, removeRule, saveFlowPrefs, setOn, setStepPrefs, toggleCollapsed, toggleSelected } from './prefs';
import { details, KEY_METRIC_OF_ORDERS, model } from './fixtures.test-util';
import { memoryCollections } from '../store/collections';
import { EMPTY_FLOW } from './types';
import type { FlowPrefs } from './types';

const inc = { classId: 'O', field: 'status', operator: 'eq' as const, value: 'paid', slice: false };
const exc = { ...inc, operator: 'neq' as const };

describe('read, load and save', () => {
  it('reads a v1 doc and drops what is malformed', () => {
    expect(readFlowPrefs({ v: 1, on: true, selected: ['O', 'O', 3], steps: { O: { metric: { kind: 'uniqueCount' }, stack: 'status' }, X: { metric: 'bad' } }, collapsed: [{ classId: 'O', key: 'paid' }, {}], rules: [{ classId: 'O', field: 'status', operator: 'eq', value: 'paid', slice: false }, { operator: 'drop' }] }))
      .toEqual({ on: true, selected: ['O'], steps: { O: { metric: { kind: 'uniqueCount' }, stack: 'status' } }, collapsed: [{ classId: 'O', key: 'paid' }], rules: [{ classId: 'O', field: 'status', operator: 'eq', value: 'paid', slice: false }] });
    expect(readFlowPrefs({ on: true })).toEqual(EMPTY_FLOW);
    expect(readFlowPrefs(null)).toEqual(EMPTY_FLOW);
  });
  it('caps selected at 20', () => {
    const ids = Array.from({ length: 30 }, (_, i) => `c${i}`);
    expect(readFlowPrefs({ v: 1, selected: ids }).selected).toEqual(ids.slice(0, 20));
  });
  it('saves and loads round trip', async () => {
    const store = memoryCollections();
    const p = { ...EMPTY_FLOW, on: true, selected: ['O', 'S'] };
    await saveFlowPrefs(store, p);
    expect(await loadFlowPrefs(store)).toEqual(p);
  });
  it('loads the empty flow when nothing is saved or the read fails', async () => {
    expect(await loadFlowPrefs(memoryCollections())).toEqual(EMPTY_FLOW);
    const broken = { collections: () => ({ get: () => Promise.reject(new Error('x')), put: async () => undefined }) };
    expect(await loadFlowPrefs(broken)).toEqual(EMPTY_FLOW);
  });
});

describe('cleanFlowPrefs', () => {
  it('cleans gone classes, metrics, Stack by fields and rules', () => {
    const p: FlowPrefs = {
      on: true,
      selected: ['O', 'gone', 'S'],
      steps: {
        O: { metric: { kind: 'metric', metricId: KEY_METRIC_OF_ORDERS }, stack: 'status' },
        S: { metric: { kind: 'metric', metricId: 'gone' }, stack: 'source' },
        C: { metric: { kind: 'uniqueCount' } },
        P: { metric: { kind: 'uniqueCount' }, stack: 'gone' },
        gone: { metric: { kind: 'uniqueCount' } },
      },
      collapsed: [{ classId: 'O', key: 'paid' }, { classId: 'gone', key: 'x' }],
      rules: [inc, { ...inc, field: 'gone' }, { ...inc, classId: 'gone' }, { ...inc, classId: 'X', field: 'status' }],
    };
    const keep: FlowPrefs = { ...p, steps: { ...p.steps, S: { metric: { kind: 'uniqueCount' }, stack: 'source' } } };
    expect(cleanFlowPrefs(p, model, details)).toEqual({
      on: true,
      selected: ['O', 'S'],
      steps: { O: { metric: { kind: 'metric', metricId: KEY_METRIC_OF_ORDERS }, stack: 'status' } },
      collapsed: [{ classId: 'O', key: 'paid' }],
      rules: [inc],
    });
    // C has no metric a flow can add up and gone is no class: both steps drop; S's step has an offered metric and a real Stack by field, so it stays
    expect(cleanFlowPrefs(keep, model, details).steps.S).toEqual({ metric: { kind: 'uniqueCount' }, stack: 'source' });
  });
  it('keeps what it cannot check: a class with no detail', () => {
    const p: FlowPrefs = { ...EMPTY_FLOW, steps: { O: { metric: { kind: 'metric', metricId: 'gone' }, stack: 'gone' } }, rules: [{ ...inc, field: 'gone' }] };
    expect(cleanFlowPrefs(p, model, new Map())).toBe(p);
  });
  it('returns the same object when nothing is gone', () => {
    const p = { ...EMPTY_FLOW, selected: ['O'] };
    expect(cleanFlowPrefs(p, model, details)).toBe(p);
  });
});

describe('edits', () => {
  it('toggles and clears the selection, and turns the flow on or off', () => {
    expect(toggleSelected(EMPTY_FLOW, 'O').selected).toEqual(['O']);
    expect(toggleSelected(toggleSelected(EMPTY_FLOW, 'O'), 'O').selected).toEqual([]);
    expect(clearSelected({ ...EMPTY_FLOW, selected: ['O'] }).selected).toEqual([]);
    expect(setOn(EMPTY_FLOW, true).on).toBe(true);
  });
  it('keeps one of Include and Exclude for the same value', () => {
    expect(addRule(addRule(EMPTY_FLOW, inc), exc).rules).toEqual([exc]);
    expect(addRule(addRule(EMPTY_FLOW, exc), inc).rules).toEqual([inc]);
    expect(addRule(addRule(EMPTY_FLOW, inc), inc).rules).toEqual([inc]);
  });
  it('removes a rule by index', () => {
    const p = { ...EMPTY_FLOW, rules: [inc, { ...inc, value: 'open' }] };
    expect(removeRule(p, 0).rules).toEqual([{ ...inc, value: 'open' }]);
  });
  it('toggles collapsed nodes', () => {
    const p = toggleCollapsed(EMPTY_FLOW, 'O', 'paid');
    expect(isCollapsed(p, 'O', 'paid')).toBe(true);
    expect(isCollapsed(toggleCollapsed(p, 'O', 'paid'), 'O', 'paid')).toBe(false);
  });
  it('drops collapsed nodes of a step whose Stack by changes', () => {
    const p = { ...EMPTY_FLOW, collapsed: [{ classId: 'O', key: 'paid' }, { classId: 'S', key: 'x' }] };
    expect(setStepPrefs(p, 'O', { metric: { kind: 'uniqueCount' }, stack: 'paid' }).collapsed).toEqual([{ classId: 'S', key: 'x' }]);
    const same = setStepPrefs({ ...p, steps: { O: { metric: { kind: 'uniqueCount' }, stack: 'paid' } } }, 'O', { metric: { kind: 'uniqueCount' }, stack: 'paid' });
    expect(same.collapsed).toEqual(p.collapsed);
  });
});
