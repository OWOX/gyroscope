import { dateCandidates, formatFor, kindFor, numericFields, planCandidates, type FieldCand } from '../setup/recommend/fields';
import type { MartNode } from '../model/graph';
import type { AggFn, Measure, MetricFormat, PlanShape } from '../types';
import { ON_CARD_MAX, type FlowClass, type FlowMetric } from './types';

export interface Opt { value: string; label: string }

/** A labelled select; a member sees the chosen label as text. */
export function Pick({ label, value, options, onChange, readOnly, disabled }: { label: string; value: string; options: Opt[]; onChange: (v: string) => void; readOnly?: boolean; disabled?: boolean }) {
  const shown = options.find((o) => o.value === value)?.label ?? value;
  return (
    <label className="gy-vf-f"><span className="gy-vf-fl">{label}</span>
      {readOnly ? <span className="gy-vf-ft">{shown}</span> : (
        <select className="gy-select" aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </label>
  );
}

const AGG: [AggFn, string][] = [['SUM', 'Sum'], ['COUNT', 'Count'], ['COUNT_DISTINCT', 'Count distinct'], ['AVG', 'Average'], ['MIN', 'Min'], ['MAX', 'Max']];
const SHAPES: [PlanShape, string][] = [['daily', 'Spread daily'], ['cumulative', 'Cumulative'], ['level', 'Level']];
const FORMATS: [MetricFormat, string][] = [['number', 'Number'], ['percent', 'Percent'], ['currency', 'Currency']];

/** Numeric fields of a Data Mart, plan-like ones included, each path once. */
const seriesFields = (n: MartNode): FieldCand[] => {
  const seen = new Set<string>();
  return [...planCandidates([n]), ...numericFields([n])].filter((c) => !seen.has(c.path) && !!seen.add(c.path));
};
const withCurrent = (opts: Opt[], value: string | null): Opt[] => (value && !opts.some((o) => o.value === value) ? [...opts, { value, label: value }] : opts);
const martOpts = (marts: MartNode[]): Opt[] => marts.map((m) => ({ value: m.id, label: m.title }));

interface Series { martId: string; measure: Measure; dateField: string }

/** Data Mart, field and date field of a series; `none` adds a "Not set" entry that clears it. */
function SeriesPicker({ prefix, value, graphNodes, none, onChange, readOnly }: { prefix: string; value: Series | null; graphNodes: MartNode[]; none?: boolean; onChange: (v: Series | null) => void; readOnly?: boolean }) {
  const usable = graphNodes.filter((n) => dateCandidates(n).length > 0 && seriesFields(n).length > 0);
  const node = graphNodes.find((n) => n.id === value?.martId);
  const marts = withCurrent(martOpts(usable), value?.martId ?? null);
  const fields = node ? withCurrent(seriesFields(node).map((c) => ({ value: c.path, label: c.label })), value?.measure.field ?? null) : [];
  const dates = node ? withCurrent(dateCandidates(node).map((c) => ({ value: c.path, label: c.label })), value?.dateField ?? null) : [];
  const pickMart = (id: string) => {
    if (!id) return onChange(null);
    const n = graphNodes.find((x) => x.id === id)!;
    const f = seriesFields(n)[0]!;
    onChange({ martId: id, measure: kindFor(f).measure, dateField: dateCandidates(n)[0]!.path });
  };
  return (
    <>
      <Pick label={`${prefix} Data Mart`} value={value?.martId ?? ''} readOnly={readOnly} onChange={pickMart} options={none ? [{ value: '', label: 'Not set' }, ...marts] : marts} />
      {value && node && (
        <>
          <Pick label={`${prefix} field`} value={value.measure.field} readOnly={readOnly} options={fields}
            onChange={(p) => onChange({ ...value, measure: kindFor(seriesFields(node).find((c) => c.path === p) ?? { path: p, label: p, type: 'NUMERIC', martId: node.id, martTitle: node.title }).measure })} />
          <Pick label={`${prefix} date field`} value={value.dateField} readOnly={readOnly} options={dates} onChange={(d) => onChange({ ...value, dateField: d })} />
        </>
      )}
    </>
  );
}

interface Props {
  cls: FlowClass; metric: FlowMetric; nodes: MartNode[]; factMartIds: string[]; readOnly: boolean; isTarget: boolean;
  /** Replaces the metric; the panel remaps links and the target when its id changes. */
  onChange: (next: FlowMetric) => void; onTarget: () => void; onRemove: () => void;
  /** Switches Settings to the Setup tab, where the target's fact and plan are set. */
  onOpenSetup?: () => void;
}

/** One metric of a class: name, fact, plan, forecast, format, card and target. */
export function MetricEditor({ cls, metric: m, nodes, factMartIds, readOnly, isTarget, onChange, onTarget, onRemove, onOpenSetup }: Props) {
  const factNode = nodes.find((n) => n.id === m.fact.martId);
  const factMarts = nodes.filter((n) => factMartIds.includes(n.id));
  const joined = m.fact.martId !== cls.entityMartId;
  const onCard = cls.metrics.filter((x) => x.onCard).length;
  const starOk = !joined && !!m.fact.dateField;
  const setFact = (martId: string, path: string | null, dateField: string | null | undefined) => {
    const n = nodes.find((x) => x.id === martId)!;
    const cand = path === null ? numericFields([n])[0] : numericFields([n]).find((c) => c.path === path) ?? { path, label: path, type: 'NUMERIC', martId, martTitle: n.title };
    if (!cand) return;
    const k = kindFor(cand);
    const alias = cand.label;
    const fmt = formatFor(cand.label);
    onChange({
      ...m, name: m.name === m.fact.alias ? alias : m.name,
      fact: { martId, measure: k.measure, kind: k.kind, alias, dateField: dateField === undefined ? dateCandidates(n)[0]?.path ?? null : dateField },
      ...(path === m.fact.measure.field && martId === m.fact.martId ? {} : fmt),
    });
  };
  const factFields = factNode ? withCurrent(numericFields([factNode]).map((c) => ({ value: c.path, label: c.label })), m.fact.measure.field) : [];
  const dates = factNode ? withCurrent(dateCandidates(factNode).map((c) => ({ value: c.path, label: c.label })), m.fact.dateField) : [];
  const forecastMode = m.forecast === null ? 'none' : m.forecast.kind;
  const who = m.name;
  // the target's fact and plan are Setup's goal: shown here, changed there
  const locked = readOnly || isTarget;

  return (
    <fieldset className="gy-vf-metric" aria-label={`Metric ${who}`}>
      <div className="gy-vf-mh">
        {locked ? <b>{m.name}</b> : <input className="gy-input gy-vf-mname" aria-label={`Name of ${who}`} value={m.name} onChange={(e) => onChange({ ...m, name: e.target.value })} />}
        {isTarget && <span className="gy-vf-star" title="Target metric">★</span>}
      </div>
      <div className="gy-vf-grid">
        <Pick label={`Fact Data Mart of ${who}`} value={m.fact.martId} readOnly={locked} options={withCurrent(martOpts(factMarts), m.fact.martId)} onChange={(id) => setFact(id, null, undefined)} />
        <Pick label={`Fact field of ${who}`} value={m.fact.measure.field} readOnly={locked} options={factFields} onChange={(p) => setFact(m.fact.martId, p, m.fact.dateField)} />
        <Pick label={`Aggregation of ${who}`} value={m.fact.measure.fn ?? ''} readOnly={locked} disabled={m.fact.measure.fn === null}
          options={m.fact.measure.fn === null ? [{ value: '', label: 'Calculated' }] : AGG.map(([v, l]) => ({ value: v, label: l }))}
          onChange={(v) => onChange({ ...m, fact: { ...m.fact, measure: { ...m.fact.measure, fn: v as AggFn } } })} />
        <Pick label={`Fact date field of ${who}`} value={m.fact.dateField ?? ''} readOnly={locked} options={[{ value: '', label: 'No date field' }, ...dates]}
          onChange={(d) => onChange({ ...m, fact: { ...m.fact, dateField: d || null } })} />
      </div>
      {isTarget && <p className="gy-vf-note"><button type="button" className="gy-btn" onClick={onOpenSetup} disabled={!onOpenSetup}>Set in Setup, Goal</button></p>}
      {joined && <p className="gy-vf-note">Shows on the main canvas once the flow view ships</p>}
      <div className="gy-vf-grid">
        <SeriesPicker prefix={`Plan of ${who}`} none readOnly={locked} graphNodes={nodes} value={m.plan}
          onChange={(v) => onChange({ ...m, plan: v && { ...v, shape: m.plan?.shape ?? (m.fact.kind === 'level' ? 'level' : 'daily') } })} />
        {m.plan && <Pick label={`Plan shape of ${who}`} value={m.plan.shape} readOnly={locked} options={SHAPES.map(([v, l]) => ({ value: v, label: l }))} onChange={(s) => onChange({ ...m, plan: { ...m.plan!, shape: s as PlanShape } })} />}
      </div>
      <div className="gy-vf-grid">
        <Pick label={`Forecast of ${who}`} value={forecastMode} readOnly={readOnly}
          options={[{ value: 'none', label: 'Not set' }, { value: 'trend', label: 'Trend of the fact' }, { value: 'mart', label: 'A Data Mart field' }]}
          onChange={(v) => {
            if (v === 'none') onChange({ ...m, forecast: null });
            else if (v === 'trend') onChange({ ...m, forecast: { kind: 'trend' } });
            else { const n = nodes.find((x) => x.id === m.fact.martId); const f = n && seriesFields(n)[0]; const d = n && dateCandidates(n)[0]; if (n && f && d) onChange({ ...m, forecast: { kind: 'mart', def: { martId: n.id, measure: kindFor(f).measure, dateField: d.path } } }); }
          }} />
        {m.forecast?.kind === 'mart' && <SeriesPicker prefix={`Forecast of ${who}`} readOnly={readOnly} graphNodes={nodes} value={m.forecast.def} onChange={(v) => v && onChange({ ...m, forecast: { kind: 'mart', def: v } })} />}
      </div>
      <div className="gy-vf-grid">
        <Pick label={`Format of ${who}`} value={m.format} readOnly={readOnly} options={FORMATS.map(([v, l]) => ({ value: v, label: l }))} onChange={(f) => onChange({ ...m, format: f as MetricFormat, currency: f === 'currency' ? m.currency : null })} />
        {m.format === 'currency' && (
          <label className="gy-vf-f"><span className="gy-vf-fl">Currency</span>
            {readOnly ? <span className="gy-vf-ft">{m.currency ?? 'None'}</span> : <input className="gy-input" aria-label={`Currency of ${who}`} maxLength={3} value={m.currency ?? ''} onChange={(e) => onChange({ ...m, currency: e.target.value.toUpperCase() || null })} />}
          </label>
        )}
      </div>
      <div className="gy-vf-mrow">
        <label className="gy-vf-check">
          <input type="checkbox" checked={m.onCard} disabled={readOnly || (!m.onCard && onCard >= ON_CARD_MAX)} onChange={(e) => onChange({ ...m, onCard: e.target.checked })} aria-label={`On the card: ${who}`} />
          On the card{!m.onCard && onCard >= ON_CARD_MAX ? ` (at most ${ON_CARD_MAX})` : ''}
        </label>
        <label className="gy-vf-check">
          <input type="checkbox" checked={m.recommended} disabled={readOnly} onChange={(e) => onChange({ ...m, recommended: e.target.checked })} aria-label={`Recommended: ${who}`} />
          Recommended
        </label>
        {!readOnly && (
          <>
            <button type="button" className="gy-btn" aria-pressed={isTarget} aria-label={`Target metric: ${who}`} disabled={!starOk} title={starOk ? undefined : 'Only a metric of the entity Data Mart with a date field can be the target'} onClick={onTarget}>★ Target</button>
            <button type="button" className="gy-btn" aria-label={`Remove metric ${who}`} onClick={onRemove}>Remove</button>
          </>
        )}
      </div>
    </fieldset>
  );
}
