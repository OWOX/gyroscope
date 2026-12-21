import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { uniqueCountMetric } from '../model/derive';
import { primaryKeyPaths } from '../model/graph';
import type { Graph } from '../model/graph-load';
import { MartIcon } from '../ui/MartIcon';
import type { FlowWarning } from './rules';
import { entityCandidates } from './rules';
import { newId } from './store';
import { boardLayout, unplaced } from './tree';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

interface Props {
  flow: FlowSettings;
  target: string | null;
  /** The Company level critical class, where every flow ends; null when no class holds the target metric. */
  criticalId: string | null;
  graph: Graph;
  warnings: FlowWarning[];
  readOnly: boolean;
  selectedId: string | null;
  martIcons: Record<string, string | null>;
  onSelect: (id: string) => void;
  onChange: (flow: FlowSettings) => void;
  /** Shown in the toolbar beside "+ Add class". */
  children?: ReactNode;
}

interface Geo { id: string; from: string; to: string; name: string; d: string; mx: number; my: number }

/** A grid row is half a board row, so a card spans two and a class centred between its causes sits on the line between them. */
const HALF_ROW = 'minmax(4.75rem, auto)';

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
export function newClass(flow: FlowSettings, graph: Graph, martId: string): FlowClass | null {
  const node = graph.nodes.find((n) => n.id === martId);
  if (!node) return null;
  const key = node.blendable.mainUniqueCountKeyFields[0] ?? primaryKeyPaths(node.detail.fields)[0];
  const uc = key === undefined ? null : uniqueCountMetric(node.detail, { ...node.blendable, mainUniqueCountKeyFields: [key] });
  const order = Math.max(-1, ...flow.classes.filter((c) => !flow.links.some((l) => l.from.classId === c.id)).map((c) => c.order)) + 1;
  const metrics: FlowMetric[] = uc ? [{ id: uc.id, name: uc.alias, fact: { martId, measure: uc.measure, dateField: uc.dateField, kind: 'flow', alias: uc.alias }, plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false }] : [];
  return { id: newId('c_'), name: node.title, entityMartId: martId, order, metrics, dimensions: [] };
}

export function FlowBoard({ flow, target, criticalId, graph, warnings, readOnly, selectedId, martIcons, onSelect, onChange, children }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const wraps = useRef(new Map<string, HTMLElement>());
  const [geo, setGeo] = useState<Geo[]>([]);
  const layout = boardLayout(flow, criticalId);
  const loose = unplaced(flow, criticalId);

  // arrow geometry from the measured card boxes: from a card's right edge to the left edge of the class it leads to
  useLayoutEffect(() => {
    const measure = () => {
      const board = boardRef.current;
      if (!board) return;
      const box = board.getBoundingClientRect();
      const next: Geo[] = [];
      for (const l of flow.links) {
        if (l.from.classId === criticalId) continue;
        const fa = wraps.current.get(l.from.classId); const ta = wraps.current.get(l.to.classId);
        if (!fa || !ta) continue;
        const A = fa.getBoundingClientRect(); const B = ta.getBoundingClientRect();
        const x1 = A.right - box.left; const y1 = A.top + 28 - box.top; const x2 = B.left - box.left - 2; const y2 = B.top + 28 - box.top;
        const mx = (x1 + x2) / 2;
        next.push({ id: l.id, from: l.from.classId, to: l.to.classId, name: l.name, d: `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`, mx, my: (y1 + y2) / 2 });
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

  const warnOf = (id: string) => warnings.filter((w) => w.classId === id);
  const idOf = (c: FlowClass) => {
    const node = graph.nodes.find((n) => n.id === c.entityMartId);
    if (!node) return null;
    const k = primaryKeyPaths(node.detail.fields);
    return { title: node.title, id: k.length === 1 ? `ID ${k[0]}` : 'no unique ID' };
  };
  const addClass = (martId: string) => {
    const c = newClass(flow, graph, martId);
    if (c) onChange({ ...flow, classes: [...flow.classes, c] });
  };
  const cardKey = (e: KeyboardEvent, id: string) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); } };

  const card = (c: FlowClass, placed: boolean, at?: { col: number; row: number }) => {
    const info = idOf(c);
    const ws = warnOf(c.id);
    return (
      <div
        key={c.id} className="gy-vf-cardwrap" data-placed={placed || undefined}
        style={at ? { gridColumnStart: String(at.col + 1), gridRowStart: String(Math.round(at.row * 2) + 1), gridRowEnd: 'span 2' } : undefined}
        ref={placed ? (el) => { if (el) wraps.current.set(c.id, el); else wraps.current.delete(c.id); } : undefined}
      >
        <div
          role="button" tabIndex={0} aria-label={c.name} aria-pressed={selectedId === c.id} data-class-id={c.id} data-warn={ws.length > 0 || undefined}
          className={`gy-vf-card${selectedId === c.id ? ' gy-vf-on' : ''}${ws.length > 0 ? ' gy-vf-warn' : ''}${c.id === criticalId ? ' gy-vf-critical' : ''}`}
          onClick={() => onSelect(c.id)} onKeyDown={(e) => cardKey(e, c.id)}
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
      </div>
    );
  };

  return (
    <div className="gy-vf-board-wrap">
      <div className="gy-vf-bar">
        {!readOnly && <AddClass primary flow={flow} graph={graph} onPick={addClass} />}
        {children}
      </div>
      <div className="gy-vf-cols" ref={boardRef} style={{ gridTemplateColumns: `repeat(${Math.max(layout.cols, 1)}, minmax(200px, 1fr))`, gridAutoRows: HALF_ROW }}>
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
                {g.name && <rect x={g.mx - w / 2} y={g.my - 10} width={w} height={20} rx={10} className="gy-vf-pill" />}
                {g.name && <text x={g.mx} y={g.my + 4} textAnchor="middle" className="gy-vf-lbl">{g.name}</text>}
              </g>
            );
          })}
        </svg>
        {layout.cells.map((cell) => { const c = flow.classes.find((x) => x.id === cell.id); return c ? card(c, true, cell) : null; })}
      </div>
      {loose.length > 0 && (
        <section className="gy-vf-loose" aria-label="Not in the tree yet">
          <h4>{`Not in the tree yet (${loose.length})`}</h4>
          <div className="gy-vf-looserow">{loose.map((c) => card(c, false))}</div>
        </section>
      )}
    </div>
  );
}
