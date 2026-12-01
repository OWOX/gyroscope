import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OwoxLike } from '../owox/sources';
import { blendables, details, model } from './fixtures.test-util';
import { FlowCanvas, RuleChips, type FlowCanvasProps } from './FlowCanvas';
import { stepOrder, resolveStep } from './steps';
import { EMPTY_FLOW, type FlowPrefs, type FlowRule, type FlowStep, type Row } from './types';

const WINDOW = { from: '2026-10-01', to: '2026-10-24' } as const;
const sessionsStack = { metric: { kind: 'uniqueCount' as const }, stack: 'source' };
const ordersMetric = { kind: 'metric' as const, metricId: 'O:revenue:SUM' };

const stepsFor = (prefs: FlowPrefs): FlowStep[] =>
  stepOrder(model, prefs.selected).map((id) => resolveStep(id, prefs.steps[id], model, details.get(id))!);
const base: FlowPrefs = { ...EMPTY_FLOW, on: true, selected: ['O', 'S'], steps: { S: sessionsStack, O: { metric: ordersMetric } } };

type Reads = { id: string; options: Record<string, unknown> }[];
const stub = (rows: (id: string, options: Record<string, unknown>) => Row[], reads: Reads = []): OwoxLike => ({
  dataMarts: {
    traverseData: async (id: string, options: Record<string, unknown>) => {
      reads.push({ id, options });
      const out = rows(id, options);
      return { async *rowChunks() { yield out; } };
    },
  },
}) as unknown as OwoxLike;

const answers = (id: string, options: Record<string, unknown>): Row[] => {
  const unique = (options.uniqueCount as string[] | undefined) ?? [];
  if (id === 'O' && unique.includes('sessions')) return [{ 'sessions.source': 'google', sessions__unique_count: 50, 'revenue | SUM': 70 }];
  if (id === 'S') return (options.column ? [{ source: 'google', 'Unique Count': 60 }, { source: 'bing', 'Unique Count': 40 }] : [{ 'Unique Count': 100 }]);
  return [{ 'revenue | SUM': 90 }];
};

const props = (over: Partial<FlowCanvasProps> = {}): FlowCanvasProps => {
  const prefs = over.prefs ?? base;
  return {
    owox: stub(answers), model, steps: stepsFor(prefs), window: WINDOW, prefs, onPrefs: () => {}, details, blendables, version: 0,
    card: (cls, menu) => <div data-class-id={cls.id}>{cls.title}{menu}</div>,
    ...over,
  };
};
const view = (over: Partial<FlowCanvasProps> = {}) => <FlowCanvas {...props(over)} />;

describe('FlowCanvas', () => {
  it('lays the cards in a row in step order with the flow under them', async () => {
    render(view());
    const cards = document.querySelector<HTMLElement>('.gy-flow-cards')!;
    expect([...cards.querySelectorAll<HTMLElement>('[data-class-id]')].map((el) => el.dataset.classId)).toEqual(['S', 'O']);
    expect(cards.style.gridTemplateColumns).toBe('repeat(2, minmax(22rem, 1fr))');
    expect(await screen.findByRole('group', { name: 'Flow' })).toBeInTheDocument();
    expect(document.querySelector('.gy-flow-plot')).toContainElement(screen.getByRole('group', { name: 'Flow' }));
  });

  it('scrolls the cards and the plot together, and never squeezes a card', async () => {
    render(view());
    const scroll = document.querySelector<HTMLElement>('.gy-flow-scroll')!;
    expect(scroll).toContainElement(document.querySelector<HTMLElement>('.gy-flow-cards'));
    expect(scroll).toContainElement(document.querySelector<HTMLElement>('.gy-flow-plot'));
    for (const slot of document.querySelectorAll<HTMLElement>('.gy-flow-slot')) expect(slot.style.width).toBe('');
    expect(document.querySelector('.gy-flow-cards')!.getAttribute('style')).not.toMatch(/minmax\(0/);
    await screen.findByRole('group', { name: 'Flow' });
  });

  it('closes the open menu when the rules change', async () => {
    const { rerender } = render(view());
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    expect(screen.getByRole('menu', { name: 'Sessions step' })).toBeInTheDocument();
    const rule: FlowRule = { classId: 'S', field: 'source', operator: 'eq', value: 'google', slice: false };
    rerender(view({ prefs: { ...base, rules: [rule] } }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('keeps the menu open while nothing in the flow changes', async () => {
    const { rerender } = render(view());
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    rerender(view());
    expect(screen.getByRole('menu', { name: 'Sessions step' })).toBeInTheDocument();
  });

  it('sends a step menu choice to onPrefs', async () => {
    const onPrefs = vi.fn();
    render(view({ onPrefs }));
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stack by' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'No stacking' }));
    expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ steps: expect.objectContaining({ S: { metric: { kind: 'uniqueCount' } } }) }));
  });

  it('collapses a node from its menu and draws the band of a collapsed one', async () => {
    const onPrefs = vi.fn();
    const { rerender } = render(view({ onPrefs }));
    fireEvent.click(await screen.findByLabelText(/Sessions · Count unique by source: google/));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse' }));
    expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ collapsed: [{ classId: 'S', key: 'google' }] }));
    expect(document.querySelector('[data-flow-band]')).toBeNull();
    rerender(view({ prefs: { ...base, collapsed: [{ classId: 'S', key: 'google' }] } }));
    await waitFor(() => expect(document.querySelector('[data-flow-band="0|google"]')).toBeTruthy());
  });

  it('adds a rule from a node menu', async () => {
    const onPrefs = vi.fn();
    render(view({ onPrefs }));
    fireEvent.click(await screen.findByLabelText(/Sessions · Count unique by source: bing/));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Exclude bing' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Slice' }));
    expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ rules: [{ classId: 'S', field: 'source', operator: 'neq', value: 'bing', slice: true }] }));
  });

  it('leaves a rule on a class that is not a step out of every read, and dims its chip', async () => {
    const reads: Reads = [];
    const rule: FlowRule = { classId: 'C', field: 'name', operator: 'eq', value: 'zed', slice: false };
    const prefs = { ...base, rules: [rule] };
    render(view({ prefs, owox: stub(answers, reads) }));
    await screen.findByRole('group', { name: 'Flow' });
    expect(JSON.stringify(reads)).not.toContain('zed');
    const { container } = render(<RuleChips rules={[rule, { ...rule, classId: 'S', field: 'source', value: 'google' }]} steps={stepsFor(prefs)} model={model} details={details} onRemove={() => {}} />);
    const chips = container.querySelectorAll('.gy-rule');
    expect(chips[0]).toHaveAttribute('data-dimmed');
    expect(chips[0]).toHaveTextContent('Customers · name is zed');
    expect(chips[1]).not.toHaveAttribute('data-dimmed');
    expect(chips[1]).toHaveTextContent('Sessions · source is google');
  });

  it('shows a slice tag and removes a rule by its x', () => {
    const onRemove = vi.fn();
    const rule: FlowRule = { classId: 'S', field: 'source', operator: 'eq', value: 'google', slice: true };
    render(<RuleChips rules={[rule]} steps={stepsFor(base)} model={model} details={details} onRemove={onRemove} />);
    expect(screen.getByText('slice')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sessions · source is google' }));
    expect(onRemove).toHaveBeenCalledWith(0);
  });

  describe('notes', () => {
    const unstacked: FlowPrefs = { ...base, steps: { S: { metric: { kind: 'uniqueCount' } }, O: { metric: ordersMetric } } };

    it('says a flow needs values of 0 or more', async () => {
      render(view({ prefs: unstacked, owox: stub((id) => (id === 'O' ? [{ 'revenue | SUM': -5 }] : [{ 'Unique Count': 10 }])) }));
      expect(await screen.findByText('A flow needs values of 0 or more; a step has negative values.')).toBeInTheDocument();
      expect(screen.queryByText(/One record can sit/)).toBeNull();
    });

    it('says a step has no positive values', async () => {
      render(view({ prefs: unstacked, owox: stub((id) => (id === 'O' ? [{ 'revenue | SUM': 0 }] : [{ 'Unique Count': 10 }])) }));
      expect(await screen.findByText('A step has no positive values to draw.')).toBeInTheDocument();
    });

    it('warns about records under more than one node when a link was read', async () => {
      render(view());
      expect(await screen.findByText("One record can sit under more than one node, so a step's values and its ribbons can add up to more than its total.")).toBeInTheDocument();
      expect(screen.queryByText(/Showing the largest/)).toBeNull();
    });

    it('has no note for two unstacked steps', async () => {
      render(view({ prefs: unstacked, owox: stub((id) => (id === 'O' ? [{ 'revenue | SUM': 5 }] : [{ 'Unique Count': 10 }])) }));
      await screen.findByRole('group', { name: 'Flow' });
      expect(document.querySelector('.gy-flow-notes')).toBeNull();
    });

    it('says the largest 5,000 combinations are shown when a read hits its limit', async () => {
      const many = Array.from({ length: 500 }, (_, i) => ({ source: `s${i}`, 'Unique Count': i + 1 }));
      render(view({ owox: stub((id, o) => (id === 'S' && o.column ? many : answers(id, o))) }));
      const notes = await waitFor(() => { const n = document.querySelector<HTMLElement>('.gy-flow-notes'); expect(n).toBeTruthy(); return n!; });
      expect(within(notes).getByText('Showing the largest 5,000 combinations; smaller flows are left out.')).toBeInTheDocument();
    });
  });

  it('keeps drawing the last flow under the loading bar while new reads run', async () => {
    let hold: Promise<void> | null = null;
    const owox = {
      dataMarts: {
        traverseData: async (id: string, options: Record<string, unknown>) => {
          if (hold) await hold;
          const out = answers(id, options);
          return { async *rowChunks() { yield out; } };
        },
      },
    } as unknown as OwoxLike;
    const { rerender } = render(view({ owox }));
    await screen.findByRole('group', { name: 'Flow' });
    hold = new Promise(() => {});
    rerender(view({ owox, prefs: { ...base, steps: { S: sessionsStack, O: { metric: { kind: 'uniqueCount' } } } } }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByRole('group', { name: 'Flow' })).toBeInTheDocument();
    expect(document.querySelector('[data-flow-node="0|google"]')).toBeTruthy();
    // the stale nodes are inert: no button, no menu
    expect(document.querySelector('[data-flow-node="0|google"]')).not.toHaveAttribute('role', 'button');
  });

  it('does not reuse the last flow when a step changes its stack', async () => {
    let hold: Promise<void> | null = null;
    const owox = {
      dataMarts: {
        traverseData: async (id: string, options: Record<string, unknown>) => {
          if (hold) await hold;
          const out = answers(id, options);
          return { async *rowChunks() { yield out; } };
        },
      },
    } as unknown as OwoxLike;
    const { rerender } = render(view({ owox }));
    await screen.findByRole('group', { name: 'Flow' });
    hold = new Promise(() => {});
    rerender(view({ owox, prefs: { ...base, steps: { S: { metric: { kind: 'uniqueCount' } }, O: { metric: ordersMetric } } } }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('group', { name: 'Flow' })).toBeNull();
  });

  it('draws no chart when every step folds to nothing', async () => {
    render(view({ prefs: { ...base, steps: { S: { metric: { kind: 'uniqueCount' } }, O: { metric: ordersMetric } } }, owox: stub((id) => (id === 'O' ? [{ 'revenue | SUM': 0 }] : [{ 'Unique Count': 0 }])) }));
    await screen.findByText('A step has no positive values to draw.');
    expect(document.querySelector('.gy-flow-plot svg')).toBeNull();
  });

  it('makes the last step\'s node inert: no menu to open', async () => {
    render(view());
    await screen.findByRole('group', { name: 'Flow' });
    const last = document.querySelector('[data-flow-node^="1|"]')!;
    expect(last).not.toHaveAttribute('role', 'button');
    expect(last).not.toHaveAttribute('aria-haspopup');
    expect(document.querySelector('[data-flow-node="0|google"]')).toHaveAttribute('aria-haspopup', 'menu');
  });

  it('measures each node under the card, not the slot', async () => {
    const rect = (left: number, width: number) => () => ({ left, width, top: 0, right: left + width, bottom: 0, height: 0, x: left, y: 0, toJSON() {} }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('gy-card')) return rect(40, 100)();
      if (this.classList.contains('gy-flow-slot')) return rect(0, 500)();
      return rect(0, 600)();
    });
    try {
      render(view({ card: (cls, menu) => <div className="gy-card" data-class-id={cls.id}>{cls.title}{menu}</div> }));
      await screen.findByRole('group', { name: 'Flow' });
      const x = Number(document.querySelector('[data-flow-node="0|google"]')!.getAttribute('x'));
      // card centre 90 minus half a node, never the slot centre 250
      expect(x).toBeLessThan(90);
      expect(x).toBeGreaterThan(40);
    } finally { spy.mockRestore(); }
  });

  it('shows the error and a Retry that reads again', async () => {
    let fail = true;
    render(view({ owox: stub((id, o) => { if (fail && id === 'S') throw new Error('boom'); return answers(id, o); }) }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the flow: boom");
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('group', { name: 'Flow' })).toBeInTheDocument();
  });
});
