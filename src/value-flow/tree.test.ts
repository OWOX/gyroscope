import { describe, expect, it } from 'vitest';
import type { FlowSettings } from './types';
import { boardLayout, boardOrder, branchOf, causesOf, defaultPath, depths, leadsTo, reorder, setLeadsTo, unplaced } from './tree';

function flowOf(links: [string, string][], orders: Record<string, number> = {}, extra: string[] = []): FlowSettings {
  const ids: string[] = [];
  for (const [a, b] of links) for (const id of [a, b]) if (!ids.includes(id)) ids.push(id);
  for (const id of extra) if (!ids.includes(id)) ids.push(id);
  return {
    classes: ids.map((id, i) => ({ id, name: id, order: orders[id] ?? i, metrics: [] })),
    links: links.map(([a, b], i) => ({ id: `l${i}`, from: { classId: a, metricId: null }, to: { classId: b, metricId: null }, name: '' })),
  } as unknown as FlowSettings;
}

const f = flowOf([['ads', 'visitors'], ['emails', 'visitors'], ['visitors', 'users'], ['users', 'revenue'], ['partners', 'revenue']], {}, ['tickets']);

describe('tree helpers', () => {
  it('leadsTo and causesOf read the first outgoing link', () => {
    expect(leadsTo(f, 'ads')?.to.classId).toBe('visitors');
    expect(leadsTo(f, 'tickets')).toBeNull();
    expect(causesOf(f, 'visitors').map((c) => c.id)).toEqual(['ads', 'emails']);
  });
  it('depths counts links to the critical class', () => { expect(Object.fromEntries(depths(f, 'revenue'))).toEqual({ revenue: 0, users: 1, partners: 1, visitors: 2, ads: 3, emails: 3 }); });
  it('unplaced lists classes with no path', () => { expect(unplaced(f, 'revenue').map((c) => c.id)).toEqual(['tickets']); });
  it('with no critical class every class is unplaced', () => { expect(unplaced(f, null)).toHaveLength(7); expect(boardLayout(f, null)).toEqual({ cells: [], cols: 0, rows: 0 }); });
  it('boardOrder walks branches in order', () => { expect(boardOrder(f, 'revenue')).toEqual(['revenue', 'users', 'visitors', 'ads', 'emails', 'partners']); });
  it('boardLayout centres a class on its causes', () => {
    const at = Object.fromEntries(boardLayout(f, 'revenue').cells.map((c) => [c.id, [c.col, c.row]]));
    expect(at).toEqual({ ads: [0, 0], emails: [0, 1], visitors: [1, 0.5], users: [2, 0.5], partners: [2, 2], revenue: [3, 1.25] });
    expect(boardLayout(f, 'revenue')).toMatchObject({ cols: 4, rows: 3 });
  });
  it('setLeadsTo refuses a loop', () => { expect(setLeadsTo(f, 'users', 'ads', 'revenue')).toBe('This would make a loop'); expect(setLeadsTo(f, 'users', 'users', 'revenue')).toBe('This would make a loop'); });
  it('setLeadsTo refuses the critical class', () => { expect(setLeadsTo(f, 'revenue', 'users', 'revenue')).toBe('Holds the target metric'); });
  it('setLeadsTo to the same target returns the same flow', () => { expect(setLeadsTo(f, 'users', 'revenue', 'revenue')).toBe(f); });
  it('setLeadsTo replaces the link and carries the branch', () => {
    const g = setLeadsTo(f, 'visitors', 'revenue', 'revenue') as FlowSettings;
    expect(g.links.filter((l) => l.from.classId === 'visitors').map((l) => l.to.classId)).toEqual(['revenue']);
    expect(depths(g, 'revenue').get('ads')).toBe(2);
    expect(causesOf(g, 'revenue').map((c) => c.id)).toEqual(['users', 'partners', 'visitors']);
  });
  it('setLeadsTo(null) sends a class and its branch to the tray, links kept', () => {
    const g = setLeadsTo(f, 'visitors', null, 'revenue') as FlowSettings;
    expect(unplaced(g, 'revenue').map((c) => c.id).sort()).toEqual(['ads', 'emails', 'tickets', 'visitors']);
    expect(leadsTo(g, 'ads')?.to.classId).toBe('visitors');
  });
  it('reorder moves a class among its siblings', () => {
    const g = reorder(f, 'partners', 'users');
    expect(causesOf(g, 'revenue').map((c) => c.id)).toEqual(['partners', 'users']);
    expect(causesOf(g, 'revenue').map((c) => c.order)).toEqual([0, 1]);
    expect(causesOf(reorder(g, 'partners', null), 'revenue').map((c) => c.id)).toEqual(['users', 'partners']);
  });
  it('a stored loop terminates and is unplaced', () => {
    const loop = flowOf([['a', 'b'], ['b', 'a'], ['c', 'revenue']]);
    expect(unplaced(loop, 'revenue').map((c) => c.id).sort()).toEqual(['a', 'b']);
    expect(branchOf(loop, 'a')).toEqual(new Set(['a', 'b']));
  });
  it('the critical class ignores its own outgoing link', () => { expect(depths(flowOf([['revenue', 'users'], ['users', 'revenue']]), 'revenue').get('users')).toBe(1); });
  it('defaultPath follows first causes and stops where canStep says no', () => {
    expect(defaultPath(f, 'revenue', () => true, 8)).toEqual(['revenue', 'users', 'visitors', 'ads']);
    expect(defaultPath(f, 'revenue', () => true, 2)).toEqual(['revenue', 'users']);
    expect(defaultPath(f, 'revenue', (c) => c.id !== 'visitors', 8)).toEqual(['revenue', 'users']);
    expect(defaultPath(f, 'revenue', (c) => c.id !== 'revenue', 8)).toEqual([]);
  });
  it('setLeadsTo ignores the critical class link when it was moved into another class', () => {
    const g = flowOf([['users', 'revenue']]);
    const r = setLeadsTo(g, 'revenue', 'users', 'users');
    expect(typeof r).not.toBe('string');
    expect((r as FlowSettings).links.filter((l) => l.from.classId === 'revenue').map((l) => l.to.classId)).toEqual(['users']);
  });
  it('setLeadsTo accepts a class under the critical class despite its stored link', () => {
    const g = flowOf([['revenue', 'users'], ['users', 'revenue']]);
    const r = setLeadsTo(g, 'users', 'revenue', 'revenue');
    expect(typeof r).not.toBe('string');
    expect((r as FlowSettings).links.filter((l) => l.from.classId === 'users').map((l) => l.to.classId)).toEqual(['revenue']);
  });
  it('only the first outgoing link counts', () => {
    const g = flowOf([['a', 'x'], ['a', 'revenue']]);
    expect(causesOf(g, 'revenue', 'revenue')).toEqual([]);
    expect(causesOf(g, 'x').map((c) => c.id)).toEqual(['a']);
    expect(depths(g, 'revenue').has('a')).toBe(false);
  });
  it('causesOf never returns the critical class when given', () => {
    const g = flowOf([['revenue', 'users'], ['users', 'revenue']]);
    expect(causesOf(g, 'users', 'revenue')).toEqual([]);
    expect(branchOf(g, 'users', 'revenue')).toEqual(new Set(['users']));
  });
  it('reorder among a class\'s causes never renumbers the critical class', () => {
    const g = flowOf([['revenue', 'users'], ['ads', 'users'], ['emails', 'users']], { revenue: 5, ads: 0, emails: 1 });
    const r = reorder(g, 'emails', 'ads', 'revenue');
    expect(r.classes.find((c) => c.id === 'revenue')!.order).toBe(5);
    expect(causesOf(r, 'users', 'revenue').map((c) => c.id)).toEqual(['emails', 'ads']);
    expect(r.classes.find((c) => c.id === 'emails')!.order).toBe(0);
    expect(r.classes.find((c) => c.id === 'ads')!.order).toBe(1);
  });
});
