import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { uniqueCountMetric } from '../model/derive';
import { primaryKeyPaths } from '../model/graph';
import type { Graph } from '../model/graph-load';
import { MartIcon } from '../ui/MartIcon';
import { RowMenu } from '../ui/RowMenu';
import type { FlowWarning } from './rules';
import { entityCandidates, linkProblem, moveProblem } from './rules';
import { newId } from './store';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

interface Props {
  flow: FlowSettings;
  target: string | null;
  graph: Graph;
  warnings: FlowWarning[];
  readOnly: boolean;
  selectedId: string | null;
  martIcons: Record<string, string | null>;
  onSelect: (id: string) => void;
  onChange: (flow: FlowSettings) => void;
  onProblem: (text: string | null) => void;
  /** Shown in the toolbar beside "+ Add class". */
  children?: ReactNode;
}

interface Geo { id: string; from: string; to: string; name: string; d: string; mx: number; my: number; down: boolean }

const byOrder = (a: FlowClass, b: FlowClass) => a.order - b.order;

/** The metric's three dots: fact, plan, forecast; hollow when unset. */
function Dots({ m }: { m: FlowMetric }) {
  return (
    <span className="gy-vf-dots">
      <i className="gy-vf-dot" aria-label="Fact set" title="Fact" />
      <i className={`gy-vf-dot${m.plan ? '' : ' gy-vf-no'}`} aria-label={m.plan ? 'Plan set' : 'Plan not set'} title="Plan" />
      <i className={`gy-vf-dot gy-vf-fc${m.forecast ? '' : ' gy-vf-no'}`} aria-label={m.forecast ? 'Forecast set' : 'Forecast not set'} title="Forecast" />
    </span>
  );
}

/** A "+ Add class" button that opens the Data Marts able to define a class. */
export function AddClass({ flow, graph, onPick, primary }: { flow: FlowSettings; graph: Graph; onPick: (martId: string) => void; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const candidates = open ? entityCandidates(graph, flow) : [];
  return (
    <div className="gy-vf-addwrap" ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" className={primary ? 'gy-btn' : 'gy-vf-add'} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>+ Add class</button>
      {open && (
        <div role="menu" aria-label="Pick a Data Mart" className="gy-menu gy-vf-picker">
          {candidates.length === 0 && <div className="gy-vf-empty">No Data Marts left with exactly one primary key</div>}
          {candidates.map((n) => (
            <button key={n.id} type="button" role="menuitem" className="gy-menu-item" onClick={() => { setOpen(false); onPick(n.id); }}>
              <MartIcon icon={null} size={14} aria-hidden="true" />{n.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The class a Data Mart defines, named after it, with its unique count as the first metric. */
export function newClass(flow: FlowSettings, graph: Graph, martId: string, stageId: string): FlowClass | null {
  const node = graph.nodes.find((n) => n.id === martId);
  if (!node) return null;
  const key = node.blendable.mainUniqueCountKeyFields[0] ?? primaryKeyPaths(node.detail.fields)[0];
  const uc = key === undefined ? null : uniqueCountMetric(node.detail, { ...node.blendable, mainUniqueCountKeyFields: [key], blendedFields: [] });
  const order = Math.max(-1, ...flow.classes.filter((c) => c.stageId === stageId).map((c) => c.order)) + 1;
  const metrics: FlowMetric[] = uc ? [{ id: uc.id, name: uc.alias, fact: { martId, measure: uc.measure, dateField: uc.dateField, kind: 'flow', alias: uc.alias }, plan: null, forecast: null, format: 'number', currency: null, onCard: true }] : [];
  return { id: newId('c_'), name: node.title, entityMartId: martId, stageId, order, metrics };
}

export function FlowBoard({ flow, target, graph, warnings, readOnly, selectedId, martIcons, onSelect, onChange, onProblem, children }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const wraps = useRef(new Map<string, HTMLElement>());
  const [geo, setGeo] = useState<Geo[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const linking = useRef<string | null>(null);
  const moving = useRef<string | null>(null);

  // arrow geometry from the measured card boxes
  useLayoutEffect(() => {
    const measure = () => {
      const board = boardRef.current;
      if (!board) return;
      const box = board.getBoundingClientRect();
      const next: Geo[] = [];
      for (const l of flow.links) {
        const fa = wraps.current.get(l.from.classId); const ta = wraps.current.get(l.to.classId);
        if (!fa || !ta) continue;
        const A = fa.getBoundingClientRect(); const B = ta.getBoundingClientRect();
        const down = Math.abs(A.left - B.left) < 5;
        let x1: number, y1: number, x2: number, y2: number, d: string;
        if (down) {
          x1 = x2 = A.left + A.width / 2 - box.left; y1 = A.bottom - box.top; y2 = B.top - box.top - 2;
          d = `M${x1} ${y1}L${x2} ${y2}`;
        } else {
          x1 = A.right - box.left; y1 = A.top + 28 - box.top; x2 = B.left - box.left - 2; y2 = B.top + 28 - box.top;
          const mx = (x1 + x2) / 2;
          d = `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
        }
        const fromM = flow.classes.find((c) => c.id === l.from.classId)?.metrics.find((m) => m.id === l.from.metricId);
        const toM = flow.classes.find((c) => c.id === l.to.classId)?.metrics.find((m) => m.id === l.to.metricId);
        next.push({ id: l.id, from: l.from.classId, to: l.to.classId, name: l.name || (fromM && toM ? `${fromM.name} → ${toM.name}` : ''), d, mx: (x1 + x2) / 2, my: (y1 + y2) / 2, down });
      }
      setGeo((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    if (boardRef.current) ro.observe(boardRef.current);
    wraps.current.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  });

  useEffect(() => {
    const stop = () => { linking.current = null; };
    window.addEventListener('pointerup', stop);
    return () => window.removeEventListener('pointerup', stop);
  }, []);

  const warnOf = (id: string) => warnings.filter((w) => w.classId === id);
  const idOf = (c: FlowClass) => {
    const node = graph.nodes.find((n) => n.id === c.entityMartId);
    if (!node) return null;
    const k = primaryKeyPaths(node.detail.fields);
    return { title: node.title, id: k.length === 1 ? `ID ${k[0]}` : 'no unique ID' };
  };

  const finishLink = (toId: string) => {
    const fromId = linking.current;
    linking.current = null;
    if (!fromId || fromId === toId) return;
    const problem = linkProblem(flow, fromId, toId);
    const from = flow.classes.find((c) => c.id === fromId); const to = flow.classes.find((c) => c.id === toId);
    const fm = from?.metrics[0]; const tm = to?.metrics[0];
    const text = problem ?? (!fm || !tm ? 'Add a metric to both classes first' : null);
    if (text || !fm || !tm) { onProblem(text); return; }
    onProblem(null);
    onChange({ ...flow, links: [...flow.links, { id: newId('l_'), from: { classId: fromId, metricId: fm.id }, to: { classId: toId, metricId: tm.id }, name: `${fm.name} → ${tm.name}` }] });
  };

  const moveTo = (stageId: string, beforeId: string | null) => {
    const id = moving.current;
    moving.current = null;
    const card = flow.classes.find((c) => c.id === id);
    if (!id || !card) return;
    const rest = flow.classes.filter((c) => c.stageId === stageId && c.id !== id).sort(byOrder);
    const at = beforeId === null ? -1 : rest.findIndex((c) => c.id === beforeId);
    const seq = at < 0 ? [...rest, card] : [...rest.slice(0, at), card, ...rest.slice(at)];
    const place = new Map(seq.map((c, i) => [c.id, i]));
    const next = { ...flow, classes: flow.classes.map((c) => (place.has(c.id) ? { ...c, stageId, order: place.get(c.id)! } : c)) };
    const problem = moveProblem(next, id, stageId, place.get(id)!);
    if (problem) { onProblem(problem); return; }
    onProblem(null);
    onChange(next);
  };

  const addStageAfter = (i: number) => onChange({ ...flow, stages: [...flow.stages.slice(0, i + 1), { id: newId('s_'), name: 'New column' }, ...flow.stages.slice(i + 1)] });
  const rename = (id: string, name: string) => {
    setRenaming(null);
    const n = name.trim();
    if (n) onChange({ ...flow, stages: flow.stages.map((s) => (s.id === id ? { ...s, name: n } : s)) });
  };
  const addClass = (martId: string, stageId: string) => {
    const c = newClass(flow, graph, martId, stageId);
    if (c) onChange({ ...flow, classes: [...flow.classes, c] });
  };

  const cardKey = (e: KeyboardEvent, id: string) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); } };
  const firstStage = flow.stages[0];

  return (
    <div className="gy-vf-board-wrap">
      <div className="gy-vf-bar">
        {!readOnly && firstStage && <AddClass primary flow={flow} graph={graph} onPick={(m) => addClass(m, firstStage.id)} />}
        {children}
      </div>
      <div className="gy-vf-cols" ref={boardRef} style={{ gridTemplateColumns: `repeat(${flow.stages.length}, minmax(200px, 1fr))` }}>
        <svg className="gy-vf-links" aria-hidden="true">
          <defs>
            <marker id="gy-vf-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" className="gy-vf-ah" /></marker>
            <marker id="gy-vf-ahs" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" className="gy-vf-ahs" /></marker>
          </defs>
          {geo.map((g) => {
            const sel = selectedId !== null && (g.from === selectedId || g.to === selectedId);
            const w = g.name.length * 6.2 + 14;
            return (
              <g key={g.id} data-from={g.from} data-to={g.to} data-selected={sel || undefined}>
                <path d={g.d} className={`gy-vf-path${sel ? ' gy-vf-sel' : ''}`} markerEnd={`url(#${sel ? 'gy-vf-ahs' : 'gy-vf-ah'})`} />
                {g.name && <rect x={(g.down ? g.mx + 4 : g.mx - w / 2)} y={g.my - 10} width={w} height={20} rx={10} className="gy-vf-pill" />}
                {g.name && <text x={(g.down ? g.mx + 4 : g.mx - w / 2) + w / 2} y={g.my + 4} textAnchor="middle" className="gy-vf-lbl">{g.name}</text>}
              </g>
            );
          })}
        </svg>
        {flow.stages.map((s, i) => {
          const inCol = flow.classes.filter((c) => c.stageId === s.id).sort(byOrder);
          const items = [
            { label: 'Rename', icon: Pencil, onSelect: () => setRenaming(s.id) },
            { label: 'Add column after', icon: Plus, onSelect: () => addStageAfter(i) },
            ...(inCol.length === 0 && flow.stages.length > 2 ? [{ label: 'Remove', icon: Trash2, danger: true, onSelect: () => onChange({ ...flow, stages: flow.stages.filter((x) => x.id !== s.id) }) }] : []),
          ];
          return (
            <div key={s.id} className="gy-vf-col" data-testid={`col-${s.id}`} onDragOver={(e) => { if (moving.current) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (!readOnly) moveTo(s.id, null); }}>
              <div className="gy-vf-colh">
                {renaming === s.id
                  ? <input className="gy-vf-rename" autoFocus defaultValue={s.name} aria-label="Column name" onBlur={(e) => rename(s.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') rename(s.id, e.currentTarget.value); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); } }} />
                  : <b>{s.name}</b>}
                <i>{i + 1}</i>
                {!readOnly && <RowMenu label={`Column menu ${s.name}`} items={items} />}
              </div>
              {inCol.map((c) => {
                const info = idOf(c);
                const ws = warnOf(c.id);
                return (
                  <div key={c.id} className="gy-vf-cardwrap" ref={(el) => { if (el) wraps.current.set(c.id, el); else wraps.current.delete(c.id); }}>
                    <div
                      role="button" tabIndex={0} aria-label={c.name} aria-pressed={selectedId === c.id} data-class-id={c.id} data-warn={ws.length > 0 || undefined}
                      className={`gy-vf-card${selectedId === c.id ? ' gy-vf-on' : ''}${ws.length > 0 ? ' gy-vf-warn' : ''}`}
                      draggable={!readOnly}
                      onClick={() => onSelect(c.id)} onKeyDown={(e) => cardKey(e, c.id)}
                      onDragStart={(e) => { if (linking.current) { e.preventDefault(); return; } moving.current = c.id; e.dataTransfer?.setData('text/plain', c.id); }}
                      onDragEnd={() => { moving.current = null; }}
                      onDragOver={(e) => { if (moving.current) e.preventDefault(); }}
                      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (!readOnly) moveTo(s.id, c.id); }}
                      onPointerUp={() => { if (linking.current) finishLink(c.id); }}
                    >
                      <div className="gy-vf-cn">{c.name}</div>
                      {info && <div className="gy-vf-em"><MartIcon icon={martIcons[c.entityMartId]} size={14} aria-hidden="true" /><span>{info.title} · {info.id}</span></div>}
                      {c.metrics.filter((m) => m.onCard).map((m) => (
                        <div key={m.id} className="gy-vf-m">
                          <span className="gy-vf-mn">{target === m.id && <span className="gy-vf-star" title="Target metric">★</span>}{target === m.id ? ' ' : ''}{m.name}</span>
                          <Dots m={m} />
                        </div>
                      ))}
                      {ws.map((w, k) => <div key={k} className="gy-vf-wtxt">{w.text}</div>)}
                    </div>
                    {!readOnly && <span className="gy-vf-handle" aria-label={`Link from ${c.name}`} role="presentation" title="Drag to the class it leads to" onPointerDown={(e) => { e.stopPropagation(); linking.current = c.id; onProblem(null); }} />}
                  </div>
                );
              })}
              {!readOnly && <AddClass flow={flow} graph={graph} onPick={(m) => addClass(m, s.id)} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
