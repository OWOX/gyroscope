import { metricId } from '../model/derive';
import { dateCandidates, formatFor, kindFor, numericFields, planCandidates, type FieldCand } from '../setup/recommend/fields';
import { compositeFirstKey, primaryKeyPaths, type MartNode } from '../model/graph';
import type { AggFn, Measure, MetricFormat, PlanShape } from '../types';
import { ON_CARD_MAX, type FlowClass, type FlowMetric } from './types';
import { useId } from 'react';
import { Select, optionText, type SelectOption } from '../ui/Select';

export type Opt = SelectOption;

/** A labelled searchable dropdown; a member sees the chosen label as text. A disabled one reads as text too. */
export function Pick({ label, value, options, onChange, readOnly, disabled, search = 'Search' }: { label: string; value: string; options: Opt[]; onChange: (v: string) => void; readOnly?: boolean; disabled?: boolean; search?: string }) {
  const at = options.find((o) => o.value === value);
  const id = useId();
  const text = readOnly || disabled;
  return (
    <div className="gy-vf-f">
      {text ? <span className="gy-vf-fl">{label}</span> : <label className="gy-vf-fl" htmlFor={id}>{label}</label>}
      {text
        ? <span className="gy-vf-ft">{at ? optionText(at) : value}</span>
        : <Select label={label} value={value} options={options} onChange={onChange} searchPlaceholder={search} controlId={id} />}
    </div>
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
/** A Data Mart field as one dropdown value: the mart and the field path together. */
const fieldKey = (martId: string, path: string) => JSON.stringify([martId, path]);
const parseKey = (key: string) => JSON.parse(key) as [string, string];
const fieldOpt = (n: MartNode, c: FieldCand): Opt => ({ value: fieldKey(n.id, c.path), label: c.label, group: n.title, keywords: [c.path] });
/** Keeps a current value that dropped out of the list, as its raw ids, so it stays visible and selected. */
const withCurrentField = (opts: Opt[], nodes: MartNode[], martId: string, path: string | null): Opt[] => {
  if (path === null || opts.some((o) => o.value === fieldKey(martId, path))) return opts;
  return [...opts, { value: fieldKey(martId, path), label: path, group: nodes.find((n) => n.id === martId)?.title ?? martId }];
};
const withCurrent = (opts: Opt[], value: string | null): Opt[] => (value && !opts.some((o) => o.value === value) ? [...opts, { value, label: value }] : opts);

interface Series { martId: string; measure: Measure; dateField: string }

/** One dropdown of every series field, each under its Data Mart, and the date field of the chosen mart; `none` adds a "Not set" entry that clears it. */
function SeriesPicker({ fieldLabel, dateLabel, value, graphNodes, none, onChange, readOnly }: { fieldLabel: string; dateLabel: string; value: Series | null; graphNodes: MartNode[]; none?: boolean; onChange: (v: Series | null) => void; readOnly?: boolean }) {
  const usable = graphNodes.filter((n) => dateCandidates(n).length > 0 && seriesFields(n).length > 0);
  const node = graphNodes.find((n) => n.id === value?.martId);
  const all = usable.flatMap((n) => seriesFields(n).map((c) => fieldOpt(n, c)));
  const current = value ? withCurrentField(all, graphNodes, value.martId, value.measure.field) : all;
  const fields = none ? [{ value: '', label: 'Not set' }, ...current] : current;
  const dates = node ? withCurrent(dateCandidates(node).map((c) => ({ value: c.path, label: c.label })), value?.dateField ?? null) : [];
  const pick = (key: string) => {
    if (!key) return onChange(null);
    const [martId, path] = parseKey(key);
    const n = graphNodes.find((x) => x.id === martId)!;
    const cand = seriesFields(n).find((c) => c.path === path);
    if (!cand) return;
    // a field of the same mart keeps the date field; another mart starts at its first date candidate
    onChange({ martId, measure: kindFor(cand).measure, dateField: martId === value?.martId ? value.dateField : dateCandidates(n)[0]!.path });
  };
  return (
    <>
      <Pick label={fieldLabel} value={value ? fieldKey(value.martId, value.measure.field) : ''} readOnly={readOnly} onChange={pick} options={fields} search="Search fields" />
      {value && node && <Pick label={dateLabel} value={value.dateField} readOnly={readOnly} options={dates} onChange={(d) => onChange({ ...value, dateField: d })} search="Search fields" />}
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
  const setFact = (martId: string, path: string, dateField: string | null | undefined) => {
    const n = nodes.find((x) => x.id === martId)!;
    const cand = numericFields([n]).find((c) => c.path === path) ?? { path, label: path, type: 'NUMERIC', martId, martTitle: n.title };
    const k = kindFor(cand);
    const alias = cand.label;
    const fmt = formatFor(cand.label);
    onChange({
      ...m, name: m.name === m.fact.alias ? alias : m.name,
      fact: { martId, measure: k.measure, kind: k.kind, alias, dateField: dateField === undefined ? dateCandidates(n)[0]?.path ?? null : dateField },
      ...(path === m.fact.measure.field && martId === m.fact.martId ? {} : fmt),
    });
  };
  // a field of the same Data Mart keeps the date field; a field of another one starts at that mart's first date candidate
  const pickFact = (key: string) => { const [martId, path] = parseKey(key); setFact(martId, path, martId === m.fact.martId ? m.fact.dateField : undefined); };
  const factFields = withCurrentField(factMarts.flatMap((n) => numericFields([n]).map((c) => fieldOpt(n, c))), nodes, m.fact.martId, m.fact.measure.field);
  const dates = factNode ? withCurrent(dateCandidates(factNode).map((c) => ({ value: c.path, label: c.label })), m.fact.dateField) : [];
  const forecastMode = m.forecast === null ? 'none' : m.forecast.kind;
  const who = m.name;
  // the class's unique count over a composite key counts distinct combinations of every key field, so it has no one fact to pick
  const entity = nodes.find((n) => n.id === cls.entityMartId);
  const counted = entity?.blendable.mainUniqueCountKeyFields ?? [];
  // without OWOX's key list (a key field is disconnected) the schema's key paths stand in, so the count cannot be turned into a one-field count
  const lostList = counted.length === 0 && !!entity && m.fact.martId === cls.entityMartId && m.fact.measure.fn === 'COUNT_DISTINCT' && m.fact.measure.field === compositeFirstKey(entity.detail);
  const keys = lostList ? primaryKeyPaths(entity!.detail.fields) : counted;
  const compositeCount = lostList || (keys.length > 1 && m.id === metricId(cls.entityMartId, { field: keys[0]!, fn: 'COUNT_DISTINCT' }));
  // the target's fact and plan are Setup's goal: shown here, changed there
  const locked = readOnly || isTarget;

  return (
    <fieldset className="gy-vf-metric" aria-label={`Metric ${who}`}>
      <div className="gy-vf-mh">
        {locked ? <b>{m.name}</b> : <input className="gy-input gy-vf-mname" aria-label={`Name of ${who}`} value={m.name} onChange={(e) => onChange({ ...m, name: e.target.value })} />}
        {isTarget && <span className="gy-vf-star" title="Target metric">★</span>}
      </div>
      <div className="gy-vf-grid">
        {compositeCount ? (
          <div className="gy-vf-f"><span className="gy-vf-fl">{`Fact of ${who}`}</span><span className="gy-vf-ft">{`Unique count by ${keys.join(' + ')}`}</span></div>
        ) : (
          <>
            <Pick label={`Fact of ${who}`} value={fieldKey(m.fact.martId, m.fact.measure.field)} readOnly={locked} options={factFields} onChange={pickFact} search="Search fields" />
            <Pick label={`Aggregation of ${who}`} value={m.fact.measure.fn ?? ''} readOnly={locked} disabled={m.fact.measure.fn === null}
              options={m.fact.measure.fn === null ? [{ value: '', label: 'Calculated' }] : AGG.map(([v, l]) => ({ value: v, label: l }))}
              onChange={(v) => onChange({ ...m, fact: { ...m.fact, measure: { ...m.fact.measure, fn: v as AggFn } } })} />
          </>
        )}
        <Pick label={`Fact date field of ${who}`} value={m.fact.dateField ?? ''} readOnly={locked} options={[{ value: '', label: 'No date field' }, ...dates]}
          onChange={(d) => onChange({ ...m, fact: { ...m.fact, dateField: d || null } })} search="Search fields" />
      </div>
      {isTarget && <p className="gy-vf-note"><button type="button" className="gy-btn" onClick={onOpenSetup} disabled={!onOpenSetup}>Set in Setup, Goal</button></p>}
      {joined && <p className="gy-vf-note">Shows on the main canvas once the funnel view ships</p>}
      <div className="gy-vf-grid">
        <SeriesPicker fieldLabel={`Plan of ${who}`} dateLabel={`Plan date field of ${who}`} none readOnly={locked} graphNodes={nodes} value={m.plan}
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
        {m.forecast?.kind === 'mart' && <SeriesPicker fieldLabel={`Forecast field of ${who}`} dateLabel={`Forecast date field of ${who}`} readOnly={readOnly} graphNodes={nodes} value={m.forecast.def} onChange={(v) => v && onChange({ ...m, forecast: { kind: 'mart', def: v } })} />}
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
