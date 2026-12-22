// What a funnel card shows about its Data Mart, in the words of the Data Flow plugin's Data Mart card.
// The rules and sentences are ported from that plugin (src/format.ts and src/owox.ts), so a mart reads the same in both.
import { Asterisk, Code, Grip, LoaderCircle, Plug, Shield, ShieldAlert, ShieldBan, ShieldCheck, ShieldMinus, ShieldOff, ShieldX, Table, type LucideIcon } from 'lucide-react';
import type { MartNode } from '../model/graph';
import type { Freshness, MartSummary, OwnerUser } from '../owox/sources';
import { flattenFields } from '../owox/sources';
import type { QualitySummary } from '../owox/quality';

/** The state of a mark: `idle` is "nothing has run", which stays grey rather than claiming health either way. */
export type Tone = 'ok' | 'notice' | 'warn' | 'bad' | 'progress' | 'idle';
/** The quality fields the card reads; the summary the API returns has more, and an older host fewer. */
type Quality = Partial<Omit<QualitySummary, 'state'>> & { state: string };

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
  const severity = (summary.errorFindings ?? 0) > 0 || summary.highestSeverity === 'error' ? 'bad'
    : (summary.warningFindings ?? 0) > 0 || summary.highestSeverity === 'warning' ? 'warn'
      : (summary.noticeFindings ?? 0) > 0 || summary.highestSeverity === 'notice' ? 'notice' : null;
  if (summary.state === 'CANCELLED') return visual(ShieldBan, 'idle', 'Cancelled');
  if ((summary.totalChecks ?? 0) > 0 && summary.notApplicableChecks === summary.totalChecks) return visual(ShieldMinus, 'idle', 'No applicable checks');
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
  'Never run': 'Data Quality has not been checked yet', 'All checks disabled': 'Data Quality checks are disabled', 'No applicable checks': 'No applicable Data Quality checks',
  Queued: 'Data Quality check queued', Running: 'Data Quality check running', Passed: 'Data Quality checks passed', 'Issues found': 'Data Quality issues found',
  'Run failed': 'Data Quality check failed', Restricted: 'Data Quality run restricted', Cancelled: 'Data Quality check cancelled', Unknown: 'Data Quality could not be read',
};
export const qualityLine = (label: string) => QUALITY[label] ?? label;

/** How many of the mart's checks came back clean, when it has run enough to know. */
export function qualityChecks(summary?: Quality): string[] {
  const total = summary?.totalChecks ?? 0;
  if (total === 0 || summary?.passedChecks === undefined) return [];
  return [`${summary.passedChecks} of ${count(total, 'check')} passed`];
}

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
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
  partial: 'Some source tables could not be checked, the actual time can only be more recent.',
  unavailable: 'The storage did not report when the source tables last changed.',
};

/** The Data Last Updated tooltip, line by line. Empty until someone has measured it. */
export function freshnessLines(f?: Freshness | null): string[] {
  const { dataLastUpdatedAt, coverage, computedAt, sources } = f ?? {};
  if (!computedAt && !dataLastUpdatedAt) return [];
  return [
    dataLastUpdatedAt ? `Source tables last changed: ${ago(dataLastUpdatedAt)}` : 'The storage did not report a modification time.',
    ...(computedAt ? [`Checked ${ago(computedAt)}`] : []),
    ...(coverage && COVERAGE[coverage] ? [COVERAGE[coverage]!] : []),
    ...(sources ?? []).map((s) => `${s.table}: ${s.dataLastUpdatedAt ? ago(s.dataLastUpdatedAt) : (s.note ?? 'unknown')}`),
    'Reflects when source tables were written to, not which period the data covers.',
  ];
}

/** What a Data Mart is shared for, in OWOX's words; nothing when it is shared for neither. */
export const sharedFor = (maintenance: boolean, reporting: boolean): string | undefined =>
  maintenance && reporting ? 'Shared for reporting & maintenance' : maintenance ? 'Shared for maintenance' : reporting ? 'Shared for reporting' : undefined;

export interface Person { id: string; name: string; avatar?: string }
/** One role and everyone holding it. */
export interface Party { role: string; who: Person[] }
const person = (u: OwnerUser): Person => ({ id: u.userId ?? '', name: u.fullName || u.email || 'Unnamed user', avatar: u.avatar ?? undefined });
/** Whoever made it, then whoever owns it; a role nobody holds is dropped. */
function owners(m: MartSummary): Party[] {
  const roles: [string, OwnerUser[] | undefined][] = [
    ['Created by', m.createdByUser ? [m.createdByUser] : undefined], ['Owners', m.ownerUsers], ['Business owners', m.businessOwnerUsers], ['Technical owners', m.technicalOwnerUsers],
  ];
  return roles.filter(([, who]) => who?.length).map(([role, who]) => ({ role, who: who!.map(person) }));
}

export interface MartFacts {
  icon: string | null | undefined;
  kind: { icon: LucideIcon; label: string } | undefined;
  fields: number; triggers: number; relationships: number; draft: boolean;
  quality: ReturnType<typeof qualityVisual> & { lines: string[] };
  freshness: string[];
  contexts: { id: string; name: string; icon: string | null | undefined }[];
  sharing: string | undefined;
  people: Party[];
}

/**
 * Everything a funnel card shows about its Data Mart, from what is loaded already: its schema and joins, its list entry and its quality summary.
 * A relationship is a join the Data Mart itself offers, so one reached through another join is not counted.
 */
export function martFacts(node: MartNode, summary: MartSummary | undefined, quality: Quality | undefined): MartFacts {
  const visual = qualityVisual(quality);
  return {
    icon: summary?.icon,
    kind: summary?.definitionType ? KIND[summary.definitionType] : undefined,
    fields: flattenFields(node.detail.fields).length,
    triggers: summary?.triggersCount ?? 0,
    relationships: node.blendable.availableSources.filter((s) => !s.aliasPath.includes('.')).length,
    draft: summary?.status === 'DRAFT',
    quality: { ...visual, lines: [visual.label, qualityLine(visual.label), ...qualityChecks(quality)] },
    freshness: freshnessLines(summary?.dataLastUpdated),
    contexts: (summary?.contexts ?? node.contexts).map((c) => ({ id: c.id, name: c.name, icon: c.icon ?? undefined })),
    sharing: sharedFor(summary?.availableForMaintenance === true, summary?.availableForReporting === true),
    people: summary ? owners(summary) : [],
  };
}
