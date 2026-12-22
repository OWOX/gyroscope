import { afterEach, expect, test, vi } from 'vitest';
import { Asterisk, CalendarClock, Code, Grip, LoaderCircle, Plug, Shield, ShieldAlert, ShieldBan, ShieldCheck, ShieldMinus, ShieldOff, ShieldX, Table } from 'lucide-react';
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
  expect(qualityLine('Passed')).toBe('Data Quality checks passed');
  expect(qualityLine('Never run')).toBe('Data Quality has not been checked yet');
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
    'Some source tables could not be checked, the actual time can only be more recent.',
    'events: no data',
    'Reflects when source tables were written to, not which period the data covers.',
  ]);
  expect(freshnessLines({ computedAt: '2026-12-21T11:00:00Z' })[0]).toBe('The storage did not report a modification time.');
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
  expect(sharedFor(true, true)).toBe('Shared for reporting & maintenance');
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
  // direct joins only: users.accounts is reached through users
  expect(f.relationships).toBe(2);
  expect(f.draft).toBe(false);
  expect(f.icon).toBe('lucide:box');
  expect(f.contexts).toEqual([{ id: 'c1', name: 'Marketing', icon: 'campaigns' }, { id: 'c2', name: 'Finance', icon: undefined }]);
  expect(f.quality).toMatchObject({ label: 'Passed', tone: 'ok', lines: ['Passed', 'Data Quality checks passed', '2 of 2 checks passed'] });
  expect(f.freshness.length).toBeGreaterThan(0);
  expect(f.sharing).toBe('Shared for reporting & maintenance');
  expect(f.people).toEqual([
    { role: 'Created by', who: [{ id: 'u1', name: 'Ann Lee', avatar: undefined }] },
    { role: 'Owners', who: [{ id: 'u2', name: 'bob@x.io', avatar: undefined }] },
  ]);
});

test('martFacts survives a list entry without any of the optional fields, and a missing summary', () => {
  const bare: MartSummary = { id: 'orders', title: 'Orders', status: 'DRAFT', description: null, contexts: [], modifiedAt: '' };
  const f = martFacts(node(), bare, undefined);
  expect(f).toMatchObject({ kind: undefined, triggers: 0, draft: true, contexts: [], sharing: undefined, people: [], freshness: [] });
  expect(f.quality.label).toBe('Unknown');
  expect(martFacts(node(), undefined, undefined)).toMatchObject({ contexts: [], triggers: 0, people: [] });
  expect(CalendarClock).toBeDefined();
});
