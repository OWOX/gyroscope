// What a funnel card shows about its Data Mart, in the words of the Data Flow plugin's Data Mart card.
// The rules and sentences are ported from that plugin (src/format.ts and src/owox.ts), so a mart reads the same in both.
import { Asterisk, Code, Grip, LoaderCircle, Plug, Shield, ShieldAlert, ShieldBan, ShieldCheck, ShieldMinus, ShieldOff, ShieldX, Table, type LucideIcon } from 'lucide-react';
import type { MartNode } from '../model/graph';
import type { MartSummary } from '../owox/sources';
import { flattenFields } from '../owox/sources';
import type { QualitySummary } from '../owox/quality';

/** The state of a mark: `idle` is "nothing has run", which stays grey rather than claiming health either way. */
export type Tone = 'ok' | 'notice' | 'warn' | 'bad' | 'progress' | 'idle';
/** The quality fields the card reads; the summary the API returns has more, and an older host fewer. */
type Quality = Partial<Omit<QualitySummary, 'state'>> & { state: string };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every number on a card, grouped by the reader's own locale. */
export const num = (n: number) => n.toLocaleString();
export const count = (n: number, noun: string) => `${num(n)} ${noun}${n === 1 ? '' : 's'}`;

/** The host's own definition-type glyphs and names. */
export const KIND: Record<string, { icon: LucideIcon; label: string }> = {
  SQL: { icon: Code, label: 'SQL' },
  TABLE: { icon: Table, label: 'Table' },
  VIEW: { icon: Grip, label: 'View' },
  TABLE_PATTERN: { icon: Asterisk, label: 'Pattern' },
  CONNECTOR: { icon: Plug, label: 'Connector' },
};

/** The data quality shield: the host's `getDataQualityStatusVisual`, same shields, labels and tones per state. */
export function qualityVisual(summary?: Quality): { icon: LucideIcon; tone: Tone; label: string; spin: boolean } {
  const visual = (icon: LucideIcon, tone: Tone, label: string, spin = false) => ({ icon, tone, label, spin });
  if (!summary) return visual(Shield, 'idle', 'Unknown');
  const n = (v: unknown) => (isNum(v) ? v : 0);
  const severity = n(summary.errorFindings) > 0 || summary.highestSeverity === 'error' ? 'bad'
    : n(summary.warningFindings) > 0 || summary.highestSeverity === 'warning' ? 'warn'
      : n(summary.noticeFindings) > 0 || summary.highestSeverity === 'notice' ? 'notice' : null;
  if (summary.state === 'CANCELLED') return visual(ShieldBan, 'idle', 'Cancelled');
  if (n(summary.totalChecks) > 0 && summary.notApplicableChecks === summary.totalChecks) return visual(ShieldMinus, 'idle', 'No applicable checks');
  switch (summary.state) {
    case 'NEVER_RUN': return visual(Shield, 'idle', 'Never run');
    case 'ALL_DISABLED': return visual(ShieldOff, 'idle', 'All checks disabled');
    case 'QUEUED': return visual(LoaderCircle, 'progress', 'Queued', true);
    case 'RUNNING': return visual(LoaderCircle, 'progress', 'Running', true);
    case 'PASSED': return visual(ShieldCheck, 'ok', 'Passed');
    case 'EXECUTION_FAILED': return visual(ShieldX, 'bad', 'Run failed');
    case 'RESTRICTED': return visual(ShieldBan, 'warn', 'Restricted');
    case 'ISSUES': return visual(ShieldAlert, severity ?? 'warn', 'Issues found');
    default: return visual(Shield, 'idle', 'Unknown');
  }
}

/** The host's own sentence for each quality state, keyed by the label its icon carries. */
const QUALITY: Record<string, string> = {
  'Never run': 'Data quality has not been checked yet', 'All checks disabled': 'Data quality checks are disabled', 'No applicable checks': 'No applicable data quality checks',
  Queued: 'Data quality check queued', Running: 'Data quality check running', Passed: 'Data quality checks passed', 'Issues found': 'Data quality issues found',
  'Run failed': 'Data quality check failed', Restricted: 'Data quality run restricted', Cancelled: 'Data quality check cancelled', Unknown: 'Data quality could not be read',
};
export const qualityLine = (label: string) => QUALITY[label] ?? label;

/** How many of the mart's checks came back clean, when it has run enough to know. */
export function qualityChecks(summary?: Quality): string[] {
  const total = summary?.totalChecks;
  if (!isNum(total) || total === 0 || !isNum(summary?.passedChecks)) return [];
  return [`${summary.passedChecks} of ${count(total, 'check')} passed`];
}

// the rest of the UI is English
const RELATIVE = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
/** "3 hours ago", from a timestamp. */
export function ago(iso: string): string {
  let value = (Date.parse(iso) - Date.now()) / 1000;
  if (Number.isNaN(value)) return iso;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['second', 60], ['minute', 60], ['hour', 24], ['day', 30], ['month', 12], ['year', Infinity]];
  for (const [unit, span] of units) {
    if (Math.abs(value) < span) return RELATIVE.format(Math.round(value), unit);
    value /= span;
  }
  return iso;
}

/** What each coverage means. It says how much could be measured, never whether anything is wrong. */
const COVERAGE: Record<string, string> = {
  complete: 'All source tables were checked.',
  partial: 'Some source tables could not be checked. The actual time can only be more recent.',
  unavailable: 'The storage did not report when the source tables last changed.',
};

/** The Data Last Updated tooltip, line by line. Empty until someone has measured it. */
export function freshnessLines(f?: unknown): string[] {
  if (!isObj(f)) return [];
  const at = isStr(f.dataLastUpdatedAt) ? f.dataLastUpdatedAt : undefined;
  const computed = isStr(f.computedAt) ? f.computedAt : undefined;
  if (!computed && !at) return [];
  const coverage = isStr(f.coverage) && Object.hasOwn(COVERAGE, f.coverage) ? COVERAGE[f.coverage]! : undefined;
  const sources = (Array.isArray(f.sources) ? f.sources : []).filter(isObj).filter((x) => isStr(x.table));
  return [
    at ? `Source tables last changed: ${ago(at)}` : 'The storage did not report a modification time.',
    ...(computed ? [`Checked ${ago(computed)}`] : []),
    ...(coverage ? [coverage] : []),
    ...sources.map((x) => `${x.table as string}: ${isStr(x.dataLastUpdatedAt) ? ago(x.dataLastUpdatedAt) : (isStr(x.note) ? x.note : 'unknown')}`),
    'Reflects when source tables were written to, not which period the data covers.',
  ];
}

/** What a Data Mart is shared for, in OWOX's words; nothing when it is shared for neither. */
export const sharedFor = (maintenance: boolean, reporting: boolean): string | undefined =>
  maintenance && reporting ? 'Shared for reporting and maintenance' : maintenance ? 'Shared for maintenance' : reporting ? 'Shared for reporting' : undefined;

export interface Person { id: string; name: string; avatar?: string }
/** One role and everyone holding it. */
export interface Party { role: string; who: Person[] }
const person = (u: Record<string, unknown>): Person => ({ id: isStr(u.userId) ? u.userId : '', name: isStr(u.fullName) ? u.fullName : isStr(u.email) ? u.email : 'Unnamed user', avatar: isStr(u.avatar) ? u.avatar : undefined });
const people = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);
/** Whoever made it, then whoever owns it; a role nobody holds is dropped. */
function owners(m: MartSummary): Party[] {
  const roles: [string, Record<string, unknown>[]][] = [
    ['Created by', isObj(m.createdByUser) ? [m.createdByUser] : []], ['Owners', people(m.ownerUsers)], ['Business owners', people(m.businessOwnerUsers)], ['Technical owners', people(m.technicalOwnerUsers)],
  ];
  return roles.filter(([, who]) => who.length > 0).map(([role, who]) => ({ role, who: who.map(person) }));
}

export interface MartFacts {
  icon: string | null | undefined;
  kind: { icon: LucideIcon; label: string } | undefined;
  fields: number; triggers: number; relationships: number;
  /** Null while the quality has not been read: the card draws no mark rather than a guess. */
  quality: (ReturnType<typeof qualityVisual> & { lines: string[] }) | null;
  freshness: string[];
  contexts: { id: string; name: string; icon: string | null | undefined }[];
  sharing: string | undefined;
  people: Party[];
}

const contextsOf = (v: unknown): MartFacts['contexts'] =>
  (Array.isArray(v) ? v : []).filter(isObj).filter((c) => isStr(c.id) && isStr(c.name)).map((c) => ({ id: c.id as string, name: c.name as string, icon: isStr(c.icon) ? c.icon : undefined }));

/**
 * Everything a funnel card shows about its Data Mart, from what is loaded already: its schema and joins, its list entry and its quality summary.
 * A relationship is another Data Mart this one joins directly, counted once. Every field of the list entry is read loosely: one of the wrong
 * type leaves that part of the card out and never fails the card. `quality` is null while the summaries have not been read and undefined
 * when they were read and this Data Mart has none.
 */
export function martFacts(node: MartNode, summary: MartSummary | undefined, quality: Quality | undefined | null): MartFacts {
  const visual = qualityVisual(quality ?? undefined);
  const type = summary?.definitionType;
  const joined = new Set((Array.isArray(node.blendable.availableSources) ? node.blendable.availableSources : []).filter((s) => isObj(s) && isStr(s.aliasPath) && !s.aliasPath.includes('.') && isStr(s.dataMartId) && s.dataMartId !== node.id).map((s) => s.dataMartId));
  return {
    icon: isStr(summary?.icon) ? summary.icon : undefined,
    kind: isStr(type) && Object.hasOwn(KIND, type) ? KIND[type] : undefined,
    fields: flattenFields(node.detail.fields).length,
    triggers: isNum(summary?.triggersCount) ? summary.triggersCount : 0,
    relationships: joined.size,
    quality: quality === null ? null : { ...visual, lines: [visual.label, qualityLine(visual.label), ...qualityChecks(quality)] },
    freshness: freshnessLines(summary?.dataLastUpdated),
    contexts: contextsOf(summary ? summary.contexts : node.contexts),
    sharing: sharedFor(summary?.availableForMaintenance === true, summary?.availableForReporting === true),
    people: summary ? owners(summary) : [],
  };
}

/**
 * The words of a card for assistive technology: what its badges, freshness, contexts, sharing and people say. The quality mark speaks for itself
 * when it is drawn in the card with its lines as its name, or is a link; `qualityIsLink` is true then. Otherwise the description adds the lines.
 */
export function describeFacts(f: MartFacts, qualityIsLink = true): string {
  const badges = [f.kind?.label, `${num(f.fields)} ${f.fields === 1 ? 'field' : 'fields'}`, f.triggers > 0 ? count(f.triggers, 'trigger') : undefined, f.relationships > 0 ? count(f.relationships, 'relationship') : undefined].filter(Boolean).join(', ');
  return [
    `${badges}.`, ...(f.quality && !qualityIsLink ? f.quality.lines : []), ...f.freshness,
    ...(f.contexts.length > 0 ? [`${count(f.contexts.length, 'context')}: ${f.contexts.map((c) => c.name).join(', ')}`] : []),
    ...(f.sharing ? [f.sharing] : []), ...f.people.map((p) => `${p.role}: ${p.who.map((w) => w.name).join(', ')}`),
  ].map((l) => (l.endsWith('.') ? l : `${l}.`)).join(' ');
}
