import { useEffect, useId, useLayoutEffect, useMemo, useState, type PointerEvent, type ReactNode } from 'react';
import { compact } from '../lib/format';
import type { FlowData } from './fold';
import { labelOf } from './keys';
import { layoutFlow, nodeId, type FlowBlock, type Tone } from './layout';
import type { FlowStep } from './types';

const fillOf = (t: Tone): string => (t.kind === 'blank' ? 'var(--gy-blank)' : t.kind === 'other' ? 'var(--gy-other)' : t.color);
type Tip = { text: string; x: number; y: number };

/**
 * The flow: one block of nodes per step, each on its own scale, joined to its parent step by tapered ribbons. The step headers sit above their blocks (the canvas draws them), so the plot has no titles.
 * A node tells its value on hover and opens its menu on click, Enter or Space; a collapsed node is a hatched square and its ribbons onward are hidden.
 */
export function FlowChart({ data, steps, xs, width, collapsed, onNode, canOpen, onLayout }: {
  data: FlowData; steps: FlowStep[]; /** One x per column. */ xs: number[]; width: number; collapsed: ReadonlySet<string>;
  /** Gets the blocks of each layout, so the step headers can sit above them. */
  onLayout?: (blocks: FlowBlock[]) => void;
  /** Without it the nodes are inert and only tell their value. */
  onNode?: (step: number, key: string, anchor: Element) => void;
  /** False for a node whose menu would be empty; it then keeps its hover text but is not a button. */
  canOpen?: (step: number, key: string) => boolean;
}): ReactNode {
  const hatch = `gy-flow-hatch-${useId().replace(/:/g, '')}`;
  // keyed by the values of `xs` and `collapsed`, so a parent that rebuilds them on every render does not redraw the layout or close the hover box
  const xKey = xs.join(',');
  const collapsedKey = [...collapsed].sort().join('\u0001');
  const parentsKey = steps.map((s) => s.parent ?? '-').join(',');
  const colsKey = steps.map((s) => s.col).join(',');
  const layout = useMemo(
    () => layoutFlow({ steps: data.steps, links: data.links, parents: parentsKey.split(',').map((p) => (p === '-' ? null : Number(p))), cols: colsKey.split(',').map(Number), collapsed: new Set(collapsedKey ? collapsedKey.split('\u0001') : []), xs: xKey ? xKey.split(',').map(Number) : [] }),
    [data, collapsedKey, xKey, parentsKey, colsKey],
  );
  useLayoutEffect(() => onLayout?.(layout.blocks), [layout]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tip, setTip] = useState<Tip | null>(null);
  // a hover box closes when the layout under it changes
  useEffect(() => setTip(null), [layout]);
  const totals = data.steps.map((nodes) => nodes.reduce((s, n) => s + n.value, 0));
  const show = (text: string) => (e: PointerEvent) => setTip({ text, x: e.clientX, y: e.clientY });
  const hide = () => setTip(null);
  const unit = (s: number, n: number) => `${compact(n)} ${steps[s]?.unit ?? ''}`.trim();

  return (
    <div className="gy-flow">
      <svg role="group" aria-label="Funnel" width={width} height={layout.height} viewBox={`0 0 ${width} ${layout.height}`} style={{ display: 'block' }}>
        <defs>
          <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="var(--gy-blank)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--gy-blank-hatch)" strokeWidth="2" />
          </pattern>
        </defs>
        {layout.ribbons.map((r) => {
          const text = `${labelOf(r.source, steps[r.step]?.title)} → ${labelOf(r.target, steps[r.parent]?.title)}: ${unit(r.step, r.from)} · ${unit(r.parent, r.to)}`;
          return (
            <path key={`${r.step}|${r.source}|${r.target}`} className="gy-flow-link" data-flow-link={`${r.step}|${r.source}|${r.target}`} d={r.path} aria-hidden="true"
              fill={r.tone.kind === 'blank' ? 'var(--muted-foreground)' : fillOf(r.tone)} fillOpacity={0.4}
              onPointerEnter={show(text)} onPointerMove={show(text)} onPointerLeave={hide} />
          );
        })}
        {layout.bands.map((b) => (
          <rect key={`band-${nodeId(b.step, b.key)}`} data-flow-band={nodeId(b.step, b.key)} x={b.x} y={b.y} width={Math.max(1, b.w)} height={Math.max(1, b.h)} fill={`url(#${hatch})`} aria-hidden="true" />
        ))}
        {layout.nodes.map((n) => {
          const step = steps[n.step];
          const label = labelOf(n.key, step?.title);
          const metric = step ? `${step.title} · ${step.metricLabel}${step.stack ? ` by ${step.stack.label}` : ''}` : label;
          const text = step?.stack
            ? `${metric}: ${label}, ${unit(n.step, n.value)} (${Math.round((n.value / (totals[n.step] || 1)) * 100)}%)`
            : `${metric}: ${unit(n.step, n.value)}`;
          const live = !!onNode && (canOpen ? canOpen(n.step, n.key) : true);
          const open = (el: Element) => onNode?.(n.step, n.key, el);
          return (
            <rect key={nodeId(n.step, n.key)} className="gy-flow-node" data-flow-node={nodeId(n.step, n.key)} aria-label={text}
              {...(live ? { role: 'button', tabIndex: 0, 'aria-haspopup': 'menu' as const } : { role: 'img' })}
              x={n.x} y={n.y} width={n.w} height={Math.max(1, n.h)} fill={n.tone.kind === 'blank' ? `url(#${hatch})` : fillOf(n.tone)}
              onPointerEnter={show(text)} onPointerMove={show(text)} onPointerLeave={hide}
              {...(live ? {
                onClick: (e: React.MouseEvent<SVGRectElement>) => open(e.currentTarget),
                onKeyDown: (e: React.KeyboardEvent<SVGRectElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e.currentTarget); } },
              } : {})} />
          );
        })}
      </svg>
      {tip && <div className="gy-flow-tip" role="tooltip" style={{ left: tip.x + 12, top: tip.y + 12 }}>{tip.text}</div>}
      <div className="gy-sr-only"><table>
        <thead><tr><th>Steps</th><th>From</th><th>To</th><th>Value from</th><th>Value to</th></tr></thead>
        <tbody>
          {layout.ribbons.map((r) => (
            <tr key={`${r.step}|${r.source}|${r.target}`}>
              <td>{steps[r.step]?.title} → {steps[r.parent]?.title}</td><td>{labelOf(r.source, steps[r.step]?.title)}</td><td>{labelOf(r.target, steps[r.parent]?.title)}</td>
              <td>{unit(r.step, r.from)}</td><td>{unit(r.parent, r.to)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}
