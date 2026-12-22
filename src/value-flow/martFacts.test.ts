import { afterEach, expect, test, vi } from 'vitest';
import { Asterisk, Code, Grip, LoaderCircle, Plug, Shield, ShieldAlert, ShieldBan, ShieldCheck, ShieldMinus, ShieldOff, ShieldX, Table } from 'lucide-react';
import { fxField, fxMart } from '../test/fixtures';
import type { MartSummary } from '../owox/sources';
import { ago, count, freshnessLines, KIND, martFacts, num, qualityChecks, qualityLine, qualityVisual, sharedFor } from './martFacts';

afterEach(() => vi.useRealTimers());

test('the quality shield, state by state, as the host draws it', () => {
  expect(qualityVisual(undefined)).toMatchObject({ icon: Shield, tone: 'idle', label: 'Unknown', spin: false });
  expect(qualityVisual({ state: 'PASSED' })).toMatchObject({ icon: ShieldCheck, tone: 'ok', label: 'Passed' });
  expect(qualityVisual({ state: 'NEVER_RUN' })).toMatchObject({ icon: Shield, tone: 'idle', label: 'Never run' });
  expect(qualityVisual({ state: 'ALL_DISABLED' })).toMatchObject({ icon: ShieldOff, tone: 'idle' });
  expect(qualityVisual({ state: 'CANCELLED' })).toMatchObject({ icon: ShieldBan, tone: 'idle', label: 'Cancelled' });
  expect(qualityVisual({ state: 'EXECUTION_FAILED' })).toMatchObject({ icon: ShieldX, tone: 'bad', label: 'Run failed' });
  expect(qualityVisual({ state: 'RESTRICTED' })).toMatchObject({ icon: ShieldBan, tone: 'warn' });
  expect(qualityVisual({ state: 'RUNNING' })).toMatchObject({ icon: LoaderCircle, tone: 'progress', spin: true });
  expect(qualityVisual({ state: 'QUEUED' })).toMatchObject({ label: 'Queued', spin: true });
  expect(qualityVisual({ state: 'PASSED', totalChecks: 3, notApplicableChecks: 3 })).toMatchObject({ icon: ShieldMinus, label: 'No applicable checks' });
});

test('issues take the tone of the worst finding', () => {
  expect(qualityVisual({ state: 'ISSUES', errorFindings: 1 })).toMatchObject({ icon: ShieldAlert, tone: 'bad', label: 'Issues found' });
  expect(qualityVisual({ state: 'ISSUES', warningFindings: 2 }).tone).toBe('warn');
  expect(qualityVisual({ state: 'ISSUES', noticeFindings: 1 }).tone).toBe('notice');
  expect(qualityVisual({ state: 'ISSUES', highestSeverity: 'error' }).tone).toBe('bad');
  expect(qualityVisual({ state: 'ISSUES' }).tone).toBe('warn');
});

test('the host sentence for each quality label, and how many checks passed', () => {
  expect(qualityLine('Passed')).toBe('Data quality checks passed');
  expect(qualityLine('Never run')).toBe('Data quality has not been checked yet');
  expect(qualityLine('Something new')).toBe('Something new');
  expect(qualityChecks({ state: 'PASSED', totalChecks: 4, passedChecks: 3 })).toEqual(['3 of 4 checks passed']);
  expect(qualityChecks({ state: 'PASSED', totalChecks: 1, passedChecks: 1 })).toEqual(['1 of 1 check passed']);
  expect(qualityChecks({ state: 'PASSED' })).toEqual([]);
  expect(qualityChecks(undefined)).toEqual([]);
});

test('freshness says nothing until someone has measured it, then reads like the host tooltip', () => {
  expect(freshnessLines(undefined)).toEqual([]);
  expect(freshnessLines({})).toEqual([]);
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  const lines = freshnessLines({ dataLastUpdatedAt: '2026-12-21T09:00:00Z', computedAt: '2026-12-21T11:00:00Z', coverage: 'partial', sources: [{ table: 'events', dataLastUpdatedAt: null, note: 'no data' }] });
  expect(lines).toEqual([
    'Source tables last changed: 3 hours ago',
    'Checked 1 hour ago',
    'Some source tables could not be checked. The actual time can only be more recent.',
    'events: no data',
    'Reflects when source tables were written to, not which period the data covers.',
  ]);
  expect(freshnessLines({ computedAt: '2026-12-21T11:00:00Z' })[0]).toBe('The storage did not report a modification time.');
});

test('the spinner of a running check', () => {
  expect(martFacts(node(), summary, { state: 'RUNNING' }).quality).toMatchObject({ spin: true, tone: 'progress' });
});

test('ago, num and count', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
  expect(ago('2026-12-19T12:00:00Z')).toBe('2 days ago');
  expect(ago('not a date')).toBe('not a date');
  expect(num(1234)).toBe((1234).toLocaleString());
  expect(count(1, 'trigger')).toBe('1 trigger');
  expect(count(2, 'trigger')).toBe('2 triggers');
});

test('what a mart is shared for', () => {
  expect(sharedFor(true, true)).toBe('Shared for reporting and maintenance');
  expect(sharedFor(true, false)).toBe('Shared for maintenance');
  expect(sharedFor(false, true)).toBe('Shared for reporting');
  expect(sharedFor(false, false)).toBeUndefined();
});

test('definition types carry the host glyphs', () => {
  expect(KIND.CONNECTOR).toEqual({ icon: Plug, label: 'Connector' });
  expect(KIND.SQL).toEqual({ icon: Code, label: 'SQL' });
  expect(KIND.TABLE).toEqual({ icon: Table, label: 'Table' });
  expect(KIND.VIEW).toEqual({ icon: Grip, label: 'View' });
  expect(KIND.TABLE_PATTERN).toEqual({ icon: Asterisk, label: 'Pattern' });
});

const node = () => fxMart('orders', [fxField('id', 'STRING', { isPrimaryKey: true }), fxField('a', 'STRING'), { ...fxField('nested', 'RECORD'), fields: [fxField('b', 'STRING')] }, fxField('hidden', 'STRING', { isHiddenForReporting: true })], [
  { aliasPath: 'users', dataMartId: 'users' }, { aliasPath: 'users.accounts', dataMartId: 'accounts' }, { aliasPath: 'items', dataMartId: 'items' },
  // joined twice under another alias, and to itself: neither is another Data Mart
  { aliasPath: 'items2', dataMartId: 'items' }, { aliasPath: 'self', dataMartId: 'orders' },
], 'id');
const summary: MartSummary = {
  id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, icon: 'lucide:box', modifiedAt: '', availableForReporting: true,
  contexts: [{ id: 'c1', name: 'Marketing', icon: 'campaigns' }, { id: 'c2', name: 'Finance' }],
  definitionType: 'CONNECTOR', triggersCount: 2, availableForMaintenance: true,
  dataLastUpdated: { computedAt: '2026-12-21T11:00:00Z', dataLastUpdatedAt: '2026-12-21T09:00:00Z' },
  createdByUser: { userId: 'u1', fullName: 'Ann Lee' }, ownerUsers: [{ userId: 'u2', email: 'bob@x.io' }], technicalOwnerUsers: [],
};

test('martFacts reads everything the card shows from the Data Mart, its list entry and its quality', () => {
  const f = martFacts(node(), summary, { state: 'PASSED', totalChecks: 2, passedChecks: 2 });
  expect(f.kind).toEqual({ icon: Plug, label: 'Connector' });
  // the same count the card always showed: visible fields, a record and its parts each counted
  expect(f.fields).toBe(4);
  expect(f.triggers).toBe(2);
  // other Data Marts joined directly: not one reached through another join, not the same one twice, not itself
  expect(f.relationships).toBe(2);
  expect(f.icon).toBe('lucide:box');
  expect(f.contexts).toEqual([{ id: 'c1', name: 'Marketing', icon: 'campaigns' }, { id: 'c2', name: 'Finance', icon: undefined }]);
  expect(f.quality).toMatchObject({ label: 'Passed', tone: 'ok', lines: ['Passed', 'Data quality checks passed', '2 of 2 checks passed'] });
  expect(f.freshness.length).toBeGreaterThan(0);
  expect(f.sharing).toBe('Shared for reporting and maintenance');
  expect(f.people).toEqual([
    { role: 'Created by', who: [{ id: 'u1', name: 'Ann Lee', avatar: undefined }] },
    { role: 'Owners', who: [{ id: 'u2', name: 'bob@x.io', avatar: undefined }] },
  ]);
});

test('martFacts survives a list entry without any of the optional fields, and a missing summary', () => {
  const bare: MartSummary = { id: 'orders', title: 'Orders', status: 'DRAFT', description: null, contexts: [], modifiedAt: '' };
  const f = martFacts(node(), bare, undefined);
  expect(f).toMatchObject({ kind: undefined, triggers: 0, contexts: [], sharing: undefined, people: [], freshness: [] });
  expect(f.quality?.label).toBe('Unknown');
  // a quality that has not been read draws no mark at all
  expect(martFacts(node(), bare, null).quality).toBeNull();
  expect(martFacts(node(), undefined, undefined)).toMatchObject({ contexts: [], triggers: 0, people: [] });
});

test.each([
  ['contexts is not a list', { contexts: 'Marketing' }],
  ['contexts holds nulls and entries without an id or a name', { contexts: [null, 3, {}, { id: 'c' }, { name: 'n' }, { id: 5, name: 'x' }] }],
  ['sources is not a list', { dataLastUpdated: { computedAt: '2026-12-21T11:00:00Z', sources: 'events' } }],
  ['sources holds nulls and nameless tables', { dataLastUpdated: { computedAt: '2026-12-21T11:00:00Z', sources: [null, {}, { table: 7 }] } }],
  ['freshness is not an object', { dataLastUpdated: 'yesterday' }],
  ['owner lists are not lists', { createdByUser: 'Ann', ownerUsers: 'Bob', businessOwnerUsers: { a: 1 }, technicalOwnerUsers: 4 }],
  ['owner lists hold nulls and non-string names', { ownerUsers: [null, { userId: 1, fullName: 5, email: {} }, 'x'], createdByUser: { userId: 'u', fullName: ['Ann'] } }],
  ['triggersCount is not a number', { triggersCount: '3' }],
  ['triggersCount is not finite', { triggersCount: Number.POSITIVE_INFINITY }],
  ['definitionType is a name from the object prototype', { definitionType: 'constructor' }],
  ['definitionType is not a string', { definitionType: 7 }],
])('martFacts leaves a part out and never throws when %s', (_name, loose) => {
  const bad = { ...summary, ...loose } as unknown as MartSummary;
  expect(() => martFacts(node(), bad, { state: 'ISSUES', totalChecks: '4', passedChecks: 'x', errorFindings: null } as never)).not.toThrow();
  const f = martFacts(node(), bad, undefined);
  expect(Number.isFinite(f.triggers)).toBe(true);
  expect(f.kind === undefined || typeof f.kind.label === 'string').toBe(true);
  for (const c of f.contexts) expect(typeof c.name).toBe('string');
  for (const p of f.people) for (const w of p.who) expect(typeof w.name).toBe('string');
});

test('a context that is fine survives one that is not', () => {
  const f = martFacts(node(), { ...summary, contexts: [null, { id: 'c1', name: 'Marketing', icon: 7 }] } as never, undefined);
  expect(f.contexts).toEqual([{ id: 'c1', name: 'Marketing', icon: undefined }]);
});
