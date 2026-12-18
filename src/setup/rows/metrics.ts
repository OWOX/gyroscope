import { ratioMetricId } from '../../model/derive';
import { proposeFlow } from '../../value-flow/propose';
import { ratioPairs } from '../recommend/structure';
import type { Row } from '../types';
import { dismiss, make, martPage, martTitle, setOption, type Ctx } from './common';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One summary row; classes, plans and links are edited on the Value flow tab. With no flow saved it counts the proposal the tab shows. */
export function metricRows(ctx: Ctx): Row[] {
  const flow = ctx.s.flow ?? proposeFlow(ctx.s, ctx.graph).flow;
  const unplanned = flow.classes.reduce((n, c) => n + c.metrics.filter((m) => m.plan === null).length, 0);
  const row = make(ctx, 'valueflow.summary', 'valueflow.summary', 'metrics', {}, {
    state: 'done', severity: 'notice',
    current: `${count(flow.classes.length, 'class', 'classes')}, ${count(flow.links.length, 'link', 'links')}, ${count(unplanned, 'metric', 'metrics')} without a plan`,
    options: [{ id: 'valueflow.open', label: 'Open Value flow', action: { kind: 'tab', tab: 'value-flow' } }],
  });
  return [{ ...row, dismissable: false }];
}

/** One row per connected pair with no calculated metric between them, plus the ratios already saved. */
export function ratioRows(ctx: Ctx): Row[] {
  const { s, model } = ctx;
  if (!model) return [];
  const alias = (id: string) => model.metrics.find((m) => m.id === id)?.alias ?? id;
  const rows: Row[] = [];
  for (const r of s.ratios) {
    const id = r.id;
    const live = model.metrics.some((m) => m.id === r.id);
    const numMart = model.metrics.find((m) => m.id === r.numerator)?.martId;
    // a ratio points at its numerator's Data Mart only
    const link = numMart && martPage(ctx, numMart);
    const linkLabel = numMart && martTitle(ctx, numMart);
    const keep = { ...setOption('ratio:keep', 'Keep this ratio', (x) => x, link, linkLabel, numMart), keep: true };
    const remove = setOption('ratio:remove', 'Remove this ratio', (x) => ({ ...x, ratios: x.ratios.filter((y) => y.id !== r.id) }), link, linkLabel, numMart);
    const row = make(ctx, 'ratio', id, 'ratios', { A: alias(r.numerator), B: alias(r.denominator) }, {
      state: live ? 'done' : 'broken', detail: live ? undefined : "This ratio's numbers aren't on the canvas any more", current: r.name,
      options: live ? [keep, remove] : [remove, keep],
    });
    rows.push({ ...row, dismissable: false });
  }
  for (const p of ratioPairs(model, ctx.nodes)) {
    const id = ratioMetricId(p.numerator, p.denominator);
    if (s.ratios.some((r) => r.id === id)) continue;
    const skipped = s.dismissed.includes(id);
    const numMart = model.metrics.find((m) => m.id === p.numerator)?.martId;
    const row = make(ctx, 'ratio', id, 'ratios', { A: alias(p.numerator), B: alias(p.denominator) }, {
      state: skipped ? 'done' : 'open', current: skipped ? 'Skipped' : null,
      options: [
        setOption('ratio:add', `Add ${p.name}`, (x) => ({ ...x, ratios: [...x.ratios.filter((y) => y.id !== id), { id, name: p.name, numerator: p.numerator, denominator: p.denominator, format: 'number' }] }), numMart && martPage(ctx, numMart), numMart && martTitle(ctx, numMart), numMart),
        { ...setOption('ratio:skip', 'Skip this ratio', (x) => dismiss(x, id)), declines: true },
      ],
    });
    // a skipped pair stays listed so it can be changed back
    rows.push(skipped ? { ...row, dismissable: false, dismissed: true } : row);
  }
  return rows;
}
