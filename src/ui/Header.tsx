import { useId, type ReactNode } from 'react';
import { RefreshCw, Settings as SettingsIcon } from 'lucide-react';
import { formatPeriod } from '../lib/format';
import type { CacheDoc, CompareChoice, DateWindow, RangeChoice, WeekStart } from '../types';
import { DateRangePicker } from './DateRangePicker';
import { SankeyIcon } from './SankeyIcon';

function relativeTime(iso: string, now: Date): string {
  const s = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
}

interface Props {
  cache: CacheDoc | null;
  now: Date;
  /** The selected range and, when comparison is on, the window it is compared with. */
  period?: { range: DateWindow; comparison: DateWindow | null };
  /** The loading step; replaces the update time while it is set. */
  status?: string | null;
  /** No date range is chosen: the title shows, no period or update time. */
  noRange?: boolean;
}

export function Header({ cache, now, period, status = null, noRange = false }: Props) {
  const updated = status ?? (cache ? `Updated ${relativeTime(cache.refreshedAt, now)}` : 'Not loaded yet');
  const windows = period ? formatPeriod(period.range, period.comparison) : null;
  return (
    <header className="gy-header">
      <div className="gy-header-line">
        <h1 className="gy-header-title">Gyroscope</h1>
        {!noRange && <span className="gy-header-sub num" aria-live="polite">{windows ? `${windows} · ${updated}` : updated}</span>}
      </div>
    </header>
  );
}

/** The Flow toggle; while a blocker holds it off, the blocker is its tooltip. */
export function FlowButton({ on, blocker, onToggle }: { on: boolean; blocker: string | null; onToggle: () => void }) {
  const tip = useId();
  const button = (
    <button type="button" className="gy-btn gy-btn-icon gy-flow-btn" aria-pressed={on} disabled={!!blocker} aria-describedby={blocker ? tip : undefined} onClick={onToggle}>
      <SankeyIcon size={16} />Funnel
    </button>
  );
  if (!blocker) return button;
  return (
    <span className="gy-hint gy-flow-hint-wrap" tabIndex={0}>
      {button}
      <span id={tip} className="gy-hint-body" role="tooltip">{blocker}</span>
    </span>
  );
}

/**
 * The date range control, then Refresh and Settings as icons. They sit on the canvas toolbar,
 * level with the context chips.
 */
export function RangeControls({ range, compare, now, weekStart = 'monday', refreshing = false, onChange, onRefresh, onSettings, flow }: {
  flow?: ReactNode;
  range: RangeChoice | null; compare: CompareChoice; now: Date; weekStart?: WeekStart; refreshing?: boolean;
  onChange: (range: RangeChoice | null, compare: CompareChoice) => void; onRefresh: () => void; onSettings: () => void;
}) {
  return (
    <div className="gy-range">
      {flow}
      <DateRangePicker range={range} compare={compare} now={now} weekStart={weekStart} onChange={onChange} />
      {range && (
        <button type="button" className="gy-icon-btn" aria-label="Refresh" title="Refresh" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw size={16} className={refreshing ? 'gy-spin' : undefined} />
        </button>
      )}
      <button type="button" className="gy-icon-btn" aria-label="Settings" title="Settings" onClick={onSettings}>
        <SettingsIcon size={16} />
      </button>
    </div>
  );
}
