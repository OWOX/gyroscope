import { useState } from 'react';
import { metricId } from '../model/derive';
import { dateCandidates, formatFor, kindFor, numericFields } from '../setup/recommend/fields';
import type { ValueFlowState } from '../setup/useSetup';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { MetricEditor, Pick } from './MetricEditor';
import { stackOptions } from '../flow/steps';
import { MultiSelect } from '../ui/MultiSelect';
import { criticalClass, entityCandidates, factMarts } from './rules';
import { causesOf, leadsTo, reorder, setLeadsTo } from './tree';
import { ON_CARD_MAX, type FlowClass, type FlowLink, type FlowMetric } from './types';
import type { FlowDraft } from './writeBack';

const HINT = 'Shown first when Funnel is on, on the main canvas. Leave empty to show all.';
const MOVE_TARGET = 'Move the target metric first';
const KEEP_TARGET = 'The business needs a target metric. Star another metric to move it.';

type Ask = { title: string; text: string; confirm: string; run: () => void };

/** The body and footer of the class sheet: its entity Data Mart, what it leads to, metrics and recommended dimensions. Every change stages the whole next draft. */
export function ClassPanel({ state, classId, onClose, onOpenSetup }: { state: ValueFlowState; classId: string; onClose: () => void; onOpenSetup?: () => void }) {
  const { draft, graph, readOnly } = state;
  const { flow } = draft;
  const { target } = state;
  const criticalId = criticalClass(flow, state.goal)?.id ?? null;
  const cls = flow.classes.find((c) => c.id === classId);
  const [problem, setProblem] = useState('');
  const [ask, setAsk] = useState<Ask | null>(null);
  if (!cls) return null;

  const commit = (next: FlowDraft) => { setProblem(''); state.edit(next); };
  const setClass = (patch: Partial<FlowClass>) => commit({ flow: { ...flow, classes: flow.classes.map((c) => (c.id === classId ? { ...c, ...patch } : c)) } });
  const dropMetrics = (ids: string[]): FlowDraft => ({
    flow: {
      ...flow,
      classes: flow.classes.map((c) => (c.id === classId ? { ...c, metrics: c.metrics.filter((m) => !ids.includes(m.id)) } : c)),
      links: flow.links.map((l) => ({
        ...l,
        from: l.from.classId === classId && l.from.metricId !== null && ids.includes(l.from.metricId) ? { ...l.from, metricId: null } : l.from,
        to: l.to.classId === classId && l.to.metricId !== null && ids.includes(l.to.metricId) ? { ...l.to, metricId: null } : l.to,
      })),
    },
  });

  const entityOptions = entityCandidates(graph, flow, classId).map((n) => ({ value: n.id, label: n.title }));
  const holdsTarget = cls.metrics.some((m) => m.id === target);
  const changeEntity = (id: string) => {
    if (holdsTarget) { setProblem(MOVE_TARGET); return; }
    const reach = new Set(factMarts(id, graph));
    const lost = cls.metrics.filter((m) => !reach.has(m.fact.martId));
    const apply = () => {
      const base = dropMetrics(lost.map((m) => m.id));
      commit({ ...base, flow: { ...base.flow, classes: base.flow.classes.map((c) => (c.id === classId ? { ...c, entityMartId: id, name: graph.nodes.find((n) => n.id === id)?.title ?? c.name } : c)) } });
    };
    if (lost.length === 0) return apply();
    const one = lost.length === 1;
    setAsk({ title: 'Change the entity Data Mart?', text: `${one ? `The metric ${lost[0]!.name} reads` : `${lost.length} metrics read`} from Data Marts the new one doesn't join, so ${one ? 'it' : 'they'} will be removed. Links that named ${one ? 'it' : 'them'} keep their class and lose the metric.`, confirm: 'Change and remove', run: apply });
  };

  // what the class leads to, and its place among the classes that lead to the same one
  const link = leadsTo(flow, classId);
  const to = link ? flow.classes.find((c) => c.id === link.to.classId) : undefined;
  const isCritical = classId === criticalId;
  const siblings = link ? causesOf(flow, link.to.classId, criticalId) : [];
  const pos = siblings.findIndex((c) => c.id === classId);
  const nudge = (d: -1 | 1) => {
    const other = siblings[pos + d];
    if (!other) return;
    commit({ flow: reorder(flow, classId, d < 0 ? other.id : siblings[pos + 2]?.id ?? null, criticalId) });
  };
  const leadsOptions = [
    { value: '', label: 'Nothing (not in the tree)' },
    ...flow.classes.filter((c) => c.id !== classId && typeof setLeadsTo(flow, classId, c.id, criticalId) !== 'string').map((c) => ({ value: c.id, label: c.name })),
  ];
  const changeLeadsTo = (id: string) => {
    const next = setLeadsTo(flow, classId, id === '' ? null : id, criticalId);
    if (typeof next === 'string') { setProblem(next); return; }
    commit({ flow: next });
  };
  const patchLink = (id: string, patch: Partial<FlowLink>) => commit({ flow: { ...flow, links: flow.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) } });
  const martTitle = (id: string) => graph.nodes.find((n) => n.id === id)?.title ?? id;
  const metricOpts = (c: FlowClass | undefined) => [{ value: '', label: 'Pick the metrics' }, ...(c?.metrics ?? []).map((m) => ({ value: m.id, label: m.name, group: martTitle(m.fact.martId) }))];

  // metrics
  const reach = factMarts(cls.entityMartId, graph);
  const editMetric = (old: FlowMetric, edited: FlowMetric) => {
    // the ★ metric's name, date field and plan are Setup's goal: what the editor showed never goes back into the flow
    const next = old.id === target ? { ...edited, name: old.name, plan: old.plan, fact: { ...edited.fact, dateField: old.fact.dateField } } : edited;
    const id = metricId(next.fact.martId, next.fact.measure);
    if (id !== old.id && cls.metrics.some((m) => m.id === id)) { setProblem(`${cls.name} already has a metric on that field`); return; }
    const end = (e: FlowLink['from']) => (e.classId === classId && e.metricId === old.id ? { ...e, metricId: id } : e);
    commit({
      flow: { ...flow, classes: flow.classes.map((c) => (c.id === classId ? { ...c, metrics: c.metrics.map((m) => (m.id === old.id ? { ...next, id } : m)) } : c)), links: flow.links.map((l) => ({ ...l, from: end(l.from), to: end(l.to) })) },
    });
  };
  const addMetric = () => {
    const have = new Set(cls.metrics.map((m) => m.id));
    for (const id of reach) {
      const n = graph.nodes.find((x) => x.id === id);
      const cand = n && numericFields([n]).find((c) => !have.has(metricId(id, kindFor(c).measure)));
      if (!n || !cand) continue;
      const k = kindFor(cand);
      const m: FlowMetric = {
        id: metricId(id, k.measure), name: cand.label, fact: { martId: id, measure: k.measure, dateField: dateCandidates(n)[0]?.path ?? null, kind: k.kind, alias: cand.label },
        plan: null, forecast: null, recommended: false, ...formatFor(cand.label), onCard: cls.metrics.filter((x) => x.onCard).length < ON_CARD_MAX,
      };
      return setClass({ metrics: [...cls.metrics, m] });
    }
    setProblem('No more numeric fields to add');
  };

  const starred = (m: FlowMetric) => {
    if (target === m.id) { setProblem(KEEP_TARGET); return; }
    setProblem('');
    if (!link || !to) { state.setTarget(m.id); return; }
    setAsk({
      title: `Make ${cls.name} the Company level critical class?`, text: `It will stop leading to ${to.name}.`, confirm: 'Make critical',
      run: () => { commit({ flow: { ...flow, links: flow.links.filter((l) => l.id !== link.id) } }); state.setTarget(m.id); },
    });
  };

  // recommended dimensions: the entity Data Mart's own text and boolean fields
  const entity = graph.nodes.find((n) => n.id === cls.entityMartId);
  const dimOptions = stackOptions(entity?.detail).map((f) => ({ value: f.path, label: f.label, caption: entity?.title }));
  const dimAll = [...dimOptions, ...cls.dimensions.filter((p) => !dimOptions.some((o) => o.value === p)).map((p) => ({ value: p, label: p, caption: entity?.title }))];

  const hasCauses = causesOf(flow, classId, criticalId).length > 0;
  const removeClass = () => holdsTarget ? setProblem(MOVE_TARGET) : setAsk({
    title: `Remove ${cls.name}?`,
    text: hasCauses ? 'The class and its links will be removed. The classes that lead to it move to "Not in the tree yet".' : 'The class and the links that touch it will be removed.',
    confirm: 'Remove class',
    run: () => {
      commit({ flow: { ...flow, classes: flow.classes.filter((c) => c.id !== classId), links: flow.links.filter((l) => l.from.classId !== classId && l.to.classId !== classId) } });
      onClose();
    },
  });

  return (
    <div className="gy-sheet-form gy-vf-form">
      <div className="gy-sheet-body gy-vf-cp">
        <p role="status" className="gy-vf-problem">{problem}</p>
        <div className="gy-sched-box gy-vf-sec">
          <Pick label="Entity Data Mart" value={cls.entityMartId} readOnly={readOnly} onChange={changeEntity} search="Search Data Marts"
            options={entityOptions.some((o) => o.value === cls.entityMartId) ? entityOptions : [...entityOptions, { value: cls.entityMartId, label: graph.nodes.find((n) => n.id === cls.entityMartId)?.title ?? cls.entityMartId }]} />
          {isCritical
            ? <label className="gy-vf-f"><span className="gy-vf-fl">Leads to</span><span className="gy-vf-ft">Holds the target metric</span></label>
            : <Pick label="Leads to" value={link?.to.classId ?? ''} readOnly={readOnly} options={leadsOptions} onChange={changeLeadsTo} search="Search classes" />}
          {!readOnly && link && !isCritical && (
            <div className="gy-vf-mrow">
              <button type="button" className="gy-btn" disabled={pos <= 0} onClick={() => nudge(-1)}>Move up</button>
              <button type="button" className="gy-btn" disabled={pos < 0 || pos >= siblings.length - 1} onClick={() => nudge(1)}>Move down</button>
            </div>
          )}
          {link && to && !isCritical && (
            <div className="gy-vf-link">
              <Pick label={`From metric to ${to.name}`} value={link.from.metricId ?? ''} readOnly={readOnly} options={metricOpts(cls)} onChange={(v) => patchLink(link.id, { from: { ...link.from, metricId: v || null } })} />
              <Pick label={`To metric of ${to.name}`} value={link.to.metricId ?? ''} readOnly={readOnly} options={metricOpts(to)} onChange={(v) => patchLink(link.id, { to: { ...link.to, metricId: v || null } })} />
              {readOnly
                ? <span className="gy-vf-ft">{link.name}</span>
                : <input className="gy-input" aria-label={`Name of link to ${to.name}`} placeholder="Link name" value={link.name} onChange={(e) => patchLink(link.id, { name: e.target.value })} />}
            </div>
          )}
        </div>

        <div className="gy-sched-box gy-vf-sec">
          <h4>Metrics</h4>
          <p className="gy-vf-note">{HINT}</p>
          {cls.metrics.map((m, i) => (
            <MetricEditor key={i} cls={cls} metric={target === m.id && state.goal ? { ...m, name: state.goal.alias, plan: state.goal.plan, fact: { ...m.fact, dateField: state.goal.dateField } } : m} nodes={graph.nodes} factMartIds={reach} readOnly={readOnly} isTarget={target === m.id} onOpenSetup={onOpenSetup}
              onChange={(next) => editMetric(m, next)} onTarget={() => starred(m)} onRemove={() => (target === m.id ? setProblem(MOVE_TARGET) : commit(dropMetrics([m.id])))} />
          ))}
          {!readOnly && <button type="button" className="gy-btn gy-vf-self" onClick={addMetric}>+ Add metric</button>}
        </div>

        <div className="gy-sched-box gy-vf-sec">
          <h4>Recommended dimensions</h4>
          <p className="gy-vf-note">{HINT}</p>
          {readOnly
            ? <span className="gy-vf-ft">{cls.dimensions.length ? cls.dimensions.map((p) => dimAll.find((o) => o.value === p)?.label ?? p).join(', ') : 'All dimensions'}</span>
            : <MultiSelect label="Recommended dimensions" value={cls.dimensions} options={dimAll} placeholder="All dimensions" searchPlaceholder="Search fields" onChange={(next) => setClass({ dimensions: next })} />}
        </div>
        {!readOnly && <button type="button" className="gy-btn gy-vf-danger" onClick={removeClass}>Remove class</button>}
      </div>
      <div className="gy-sheet-footer">
        <button type="button" className="gy-btn gy-btn-primary gy-btn-block" onClick={onClose}>{readOnly ? 'Close' : 'Done'}</button>
        {!readOnly && <p className="gy-vf-draft">Changes are kept as a draft until you save Settings</p>}
      </div>
      {ask && <ConfirmDialog title={ask.title} description={ask.text} cancelLabel="Cancel" confirmLabel={ask.confirm} onCancel={() => setAsk(null)} onConfirm={() => { const run = ask.run; setAsk(null); run(); }} />}
    </div>
  );
}
