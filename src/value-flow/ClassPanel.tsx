import { useState } from 'react';
import { metricId } from '../model/derive';
import { dateCandidates, formatFor, kindFor, numericFields } from '../setup/recommend/fields';
import type { ValueFlowState } from '../setup/useSetup';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { MetricEditor, Pick } from './MetricEditor';
import { entityCandidates, factMarts, linkProblem, moveProblem, stepClassIds } from './rules';
import { newId } from './store';
import { ON_CARD_MAX, type FlowClass, type FlowLink, type FlowMetric, type FlowSettings } from './types';
import type { FlowDraft } from './writeBack';

const MOVE_TARGET = 'Move the target metric first';
const KEEP_TARGET = 'The business needs a target metric. Star another metric to move it.';

type Ask = { title: string; text: string; confirm: string; run: () => void };

/** Each column's classes in order, numbered 0, 1, 2 so a position can be compared and swapped. */
const normalized = (f: FlowSettings): FlowSettings => {
  const order = new Map<string, number>();
  for (const s of f.stages) stepClassIds(f).map((id) => f.classes.find((c) => c.id === id)!).filter((c) => c.stageId === s.id).forEach((c, i) => order.set(c.id, i));
  return { ...f, classes: f.classes.map((c) => ({ ...c, order: order.get(c.id) ?? c.order })) };
};

/** The side panel of one class: its entity Data Mart, column, links and metrics. Every change stages the whole next draft. */
export function ClassPanel({ state, classId, onClose, onOpenSetup }: { state: ValueFlowState; classId: string; onClose: () => void; onOpenSetup?: () => void }) {
  const { draft, graph, readOnly } = state;
  const { flow } = draft;
  const { target } = state;
  const cls = flow.classes.find((c) => c.id === classId);
  const [problem, setProblem] = useState('');
  const [ask, setAsk] = useState<Ask | null>(null);
  const [adding, setAdding] = useState<{ to: string; fromMetric: string; toMetric: string } | null>(null);
  if (!cls) return null;

  const commit = (next: FlowDraft) => { setProblem(''); state.edit(next); };
  const setClass = (patch: Partial<FlowClass>) => commit({ flow: { ...flow, classes: flow.classes.map((c) => (c.id === classId ? { ...c, ...patch } : c)) } });
  const dropMetrics = (ids: string[]): FlowDraft => ({
    flow: {
      ...flow,
      classes: flow.classes.map((c) => (c.id === classId ? { ...c, metrics: c.metrics.filter((m) => !ids.includes(m.id)) } : c)),
      links: flow.links.filter((l) => !(l.from.classId === classId && ids.includes(l.from.metricId)) && !(l.to.classId === classId && ids.includes(l.to.metricId))),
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
      commit({ ...base, flow: { ...base.flow, classes: base.flow.classes.map((c) => (c.id === classId ? { ...c, entityMartId: id } : c)) } });
    };
    if (lost.length === 0) return apply();
    const one = lost.length === 1;
    setAsk({ title: 'Change the entity Data Mart?', text: `${one ? `The metric ${lost[0]!.name} reads` : `${lost.length} metrics read`} from Data Marts the new one doesn't join, so ${one ? 'it' : 'they'} will be removed, with their links.`, confirm: 'Change and remove', run: apply });
  };

  // column and position: a refused move says why and changes nothing
  const stagePlace = (f: FlowSettings, stageId: string, order: number): boolean => {
    const why = moveProblem(f, classId, stageId, order);
    if (why) setProblem(why);
    return !why;
  };
  const colOf = (f: FlowSettings, stageId: string) => f.classes.filter((c) => c.stageId === stageId).sort((a, b) => a.order - b.order);
  const changeStage = (stageId: string) => {
    const f = normalized(flow);
    const order = colOf(f, stageId).length;
    if (!stagePlace(f, stageId, order)) return;
    commit({ flow: { ...f, classes: f.classes.map((c) => (c.id === classId ? { ...c, stageId, order } : c)) } });
  };
  const nudge = (d: -1 | 1) => {
    const f = normalized(flow);
    const col = colOf(f, cls.stageId);
    const me = col.find((c) => c.id === classId)!;
    const other = col[col.indexOf(me) + d];
    if (!other || !stagePlace(f, cls.stageId, other.order + d * 0.5)) return;
    commit({ flow: { ...f, classes: f.classes.map((c) => (c.id === me.id ? { ...c, order: other.order } : c.id === other.id ? { ...c, order: me.order } : c)) } });
  };
  const col = colOf(normalized(flow), cls.stageId);
  const pos = col.findIndex((c) => c.id === classId);

  // links out of this class
  const mine = flow.links.filter((l) => l.from.classId === classId);
  const classById = (id: string) => flow.classes.find((c) => c.id === id);
  const targets = flow.classes.filter((c) => c.id !== classId && linkProblem(flow, classId, c.id) === null);
  const metricOpts = (c: FlowClass | undefined) => (c?.metrics ?? []).map((m) => ({ value: m.id, label: m.name }));
  const startAdd = () => { const t = targets[0]; if (t) setAdding({ to: t.id, fromMetric: cls.metrics[0]?.id ?? '', toMetric: t.metrics[0]?.id ?? '' }); };
  const patchLink = (id: string, patch: Partial<FlowLink>) => commit({ flow: { ...flow, links: flow.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) } });
  const addLink = () => {
    const to = adding && classById(adding.to);
    const a = cls.metrics.find((m) => m.id === adding?.fromMetric);
    const b = to?.metrics.find((m) => m.id === adding?.toMetric);
    if (!adding || !to || !a || !b) return;
    commit({ flow: { ...flow, links: [...flow.links, { id: newId('l'), from: { classId, metricId: a.id }, to: { classId: to.id, metricId: b.id }, name: `${a.name} → ${b.name}` }] } });
    setAdding(null);
  };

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
        plan: null, forecast: null, ...formatFor(cand.label), onCard: cls.metrics.filter((x) => x.onCard).length < ON_CARD_MAX,
      };
      return setClass({ metrics: [...cls.metrics, m] });
    }
    setProblem('No more numeric fields to add');
  };

  const removeClass = () => holdsTarget ? setProblem(MOVE_TARGET) : setAsk({
    title: `Remove ${cls.name}?`, text: 'The class and the links that touch it will be removed.', confirm: 'Remove class',
    run: () => {
      commit({ flow: { ...flow, classes: flow.classes.filter((c) => c.id !== classId), links: flow.links.filter((l) => l.from.classId !== classId && l.to.classId !== classId) } });
      onClose();
    },
  });

  return (
    <section className="gy-vf-cp" aria-label={`Class ${cls.name}`}>
      <div className="gy-vf-cph">
        <h3>{cls.name}</h3>
        <button type="button" className="gy-btn" onClick={onClose}>Close</button>
      </div>
      <p role="status" className="gy-vf-problem">{problem}</p>
      <label className="gy-vf-f"><span className="gy-vf-fl">Class name</span>
        {readOnly ? <span className="gy-vf-ft">{cls.name}</span> : <input className="gy-input" aria-label="Class name" value={cls.name} onChange={(e) => setClass({ name: e.target.value })} />}
      </label>
      <Pick label="Entity Data Mart" value={cls.entityMartId} readOnly={readOnly} onChange={changeEntity}
        options={entityOptions.some((o) => o.value === cls.entityMartId) ? entityOptions : [...entityOptions, { value: cls.entityMartId, label: graph.nodes.find((n) => n.id === cls.entityMartId)?.title ?? cls.entityMartId }]} />
      <Pick label="Stage" value={cls.stageId} readOnly={readOnly} options={flow.stages.map((s) => ({ value: s.id, label: s.name }))} onChange={changeStage} />
      {!readOnly && (
        <div className="gy-vf-mrow">
          <button type="button" className="gy-btn" disabled={pos <= 0} onClick={() => nudge(-1)}>Move up</button>
          <button type="button" className="gy-btn" disabled={pos < 0 || pos >= col.length - 1} onClick={() => nudge(1)}>Move down</button>
        </div>
      )}

      <h4>Leads to</h4>
      {mine.length === 0 && <p className="gy-vf-note">No links yet</p>}
      {mine.map((l) => {
        const to = classById(l.to.classId);
        return (
          <div key={l.id} className="gy-vf-link">
            <b>{to?.name ?? 'Unknown class'}</b>
            <Pick label={`From metric to ${to?.name}`} value={l.from.metricId} readOnly={readOnly} options={metricOpts(cls)} onChange={(v) => patchLink(l.id, { from: { ...l.from, metricId: v } })} />
            <Pick label={`To metric of ${to?.name}`} value={l.to.metricId} readOnly={readOnly} options={metricOpts(to)} onChange={(v) => patchLink(l.id, { to: { ...l.to, metricId: v } })} />
            {readOnly ? <span className="gy-vf-ft">{l.name}</span> : (
              <div className="gy-vf-mrow">
                <input className="gy-input" aria-label={`Name of link to ${to?.name}`} value={l.name} onChange={(e) => patchLink(l.id, { name: e.target.value })} />
                <button type="button" className="gy-btn" aria-label={`Remove link to ${to?.name}`} onClick={() => commit({ flow: { ...flow, links: flow.links.filter((x) => x.id !== l.id) } })}>Remove</button>
              </div>
            )}
          </div>
        );
      })}
      {!readOnly && !adding && <button type="button" className="gy-btn" disabled={targets.length === 0} onClick={startAdd}>+ Add link</button>}
      {adding && (
        <div className="gy-vf-link">
          <Pick label="Link to class" value={adding.to} options={targets.map((c) => ({ value: c.id, label: c.name }))} onChange={(v) => setAdding({ to: v, fromMetric: adding.fromMetric, toMetric: classById(v)?.metrics[0]?.id ?? '' })} />
          <Pick label="From metric" value={adding.fromMetric} options={metricOpts(cls)} onChange={(v) => setAdding({ ...adding, fromMetric: v })} />
          <Pick label="To metric" value={adding.toMetric} options={metricOpts(classById(adding.to))} onChange={(v) => setAdding({ ...adding, toMetric: v })} />
          <div className="gy-vf-mrow">
            <button type="button" className="gy-btn gy-btn-primary" disabled={!adding.fromMetric || !adding.toMetric} onClick={addLink}>Add link</button>
            <button type="button" className="gy-btn" onClick={() => setAdding(null)}>Cancel</button>
          </div>
        </div>
      )}

      <h4>Metrics</h4>
      {cls.metrics.map((m, i) => (
        <MetricEditor key={i} cls={cls} metric={target === m.id && state.goal ? { ...m, name: state.goal.alias, plan: state.goal.plan, fact: { ...m.fact, dateField: state.goal.dateField } } : m} nodes={graph.nodes} factMartIds={reach} readOnly={readOnly} isTarget={target === m.id} onOpenSetup={onOpenSetup}
          onChange={(next) => editMetric(m, next)} onTarget={() => (target === m.id ? setProblem(KEEP_TARGET) : (setProblem(''), state.setTarget(m.id)))} onRemove={() => (target === m.id ? setProblem(MOVE_TARGET) : commit(dropMetrics([m.id])))} />
      ))}
      {!readOnly && <button type="button" className="gy-btn" onClick={addMetric}>+ Add metric</button>}
      {!readOnly && <button type="button" className="gy-btn gy-vf-danger" onClick={removeClass}>Remove class</button>}
      {ask && <ConfirmDialog title={ask.title} description={ask.text} cancelLabel="Cancel" confirmLabel={ask.confirm} onCancel={() => setAsk(null)} onConfirm={() => { const run = ask.run; setAsk(null); run(); }} />}
    </section>
  );
}
