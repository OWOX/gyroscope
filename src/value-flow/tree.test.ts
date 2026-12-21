import { describe, expect, it } from 'vitest';
import type { FlowSettings } from './types';
import { boardLayout, boardOrder, branchOf, causesOf, defaultPath, depths, leadsTo, moveLinkEnd, moveLinkStart, reorder, setLeadsTo, unplaced } from './tree';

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
  it('setLeadsTo refuses the critical class', () => { expect(setLeadsTo(f, 'revenue', 'users', 'revenue')).toBe('This is the goal. Change the critical number in Setup.'); });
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

describe('moving the ends of a link', () => {
  const named = (): FlowSettings => ({
    ...f,
    links: f.links.map((l) => (l.id === 'l0' ? { ...l, name: 'Clicks to visits', from: { classId: 'ads', metricId: 'm-from' }, to: { classId: 'visitors', metricId: 'm-to' } } : l)),
  });

  it('moveLinkStart gives the arrow to another class, keeping its name and to metric and clearing the from metric', () => {
    const g = moveLinkStart(named(), 'l0', 'tickets', 'revenue') as FlowSettings;
    const l = g.links.find((x) => x.id === 'l0')!;
    expect(l).toEqual({ id: 'l0', name: 'Clicks to visits', from: { classId: 'tickets', metricId: null }, to: { classId: 'visitors', metricId: 'm-to' } });
    expect(leadsTo(g, 'ads')).toBeNull();
    expect(depths(g, 'revenue').has('tickets')).toBe(true);
    expect(depths(g, 'revenue').has('ads')).toBe(false);
  });

  it('moveLinkStart replaces the link the new class had, and the old class keeps its causes', () => {
    const g = moveLinkStart(f, 'l2', 'partners', 'revenue') as FlowSettings;
    expect(g.links.filter((l) => l.from.classId === 'partners').map((l) => l.to.classId)).toEqual(['users']);
    expect(g.links.some((l) => l.id === 'l4')).toBe(false);
    expect(leadsTo(g, 'visitors')).toBeNull();
    expect(causesOf(g, 'visitors').map((c) => c.id)).toEqual(['ads', 'emails']);
    expect(unplaced(g, 'revenue').map((c) => c.id).sort()).toEqual(['ads', 'emails', 'tickets', 'visitors']);
    expect(causesOf(g, 'users', 'revenue').map((c) => c.id)).toEqual(['partners']);
  });

  it('moveLinkStart puts the new class where the old one stood among its siblings', () => {
    const g = moveLinkStart(flowOf([['ads', 'visitors'], ['emails', 'visitors'], ['visitors', 'users']], { ads: 0, emails: 1 }, ['tickets']), 'l0', 'tickets', 'users') as FlowSettings;
    expect(causesOf(g, 'visitors').map((c) => c.id)).toEqual(['tickets', 'emails']);
  });

  it('moveLinkStart and moveLinkEnd change nothing for an id that is not a class in the flow', () => {
    expect(moveLinkStart(f, 'l0', 'suggest:spare', 'revenue')).toBe(f);
    expect(moveLinkEnd(f, 'l0', 'suggest:spare', 'revenue')).toBe(f);
  });

  it('moveLinkStart refuses the critical class and a loop', () => {
    expect(moveLinkStart(f, 'l0', 'revenue', 'revenue')).toBe('This is the goal. Change the critical number in Setup.');
    expect(moveLinkStart(f, 'l0', 'users', 'revenue')).toBe('This would make a loop');
    expect(moveLinkStart(f, 'l0', 'visitors', 'revenue')).toBe('This would make a loop');
  });

  it('moveLinkStart to the class the arrow already comes from, or an unknown link, changes nothing', () => {
    expect(moveLinkStart(f, 'l0', 'ads', 'revenue')).toBe(f);
    expect(moveLinkStart(f, 'nope', 'tickets', 'revenue')).toBe(f);
  });

  it('moveLinkEnd leads the class to another, keeping its name and from metric and clearing the to metric', () => {
    const g = moveLinkEnd(named(), 'l0', 'users', 'revenue') as FlowSettings;
    expect(g.links.find((x) => x.id === 'l0')).toEqual({ id: 'l0', name: 'Clicks to visits', from: { classId: 'ads', metricId: 'm-from' }, to: { classId: 'users', metricId: null } });
    expect(g.links.filter((l) => l.from.classId === 'ads')).toHaveLength(1);
  });

  it('moveLinkEnd refuses a loop and keeps the same flow for the same target', () => {
    expect(moveLinkEnd(f, 'l2', 'ads', 'revenue')).toBe('This would make a loop');
    expect(moveLinkEnd(f, 'l0', 'visitors', 'revenue')).toBe(f);
    expect(moveLinkEnd(f, 'nope', 'users', 'revenue')).toBe(f);
  });
});
