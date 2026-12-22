import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OwoxLike } from '../owox/sources';
import { blendables, details, flowOf, goalFor, model } from './fixtures.test-util';
import { Card } from '../ui/Card';
import { HEAD_H } from './layout';
import type { CardCache, MetricResult } from '../types';
import { AddClassButton, FlowCanvas, RuleChips, type FlowCanvasProps, type FlowTreeControls } from './FlowCanvas';
import { resolveStep } from './steps';
import { EMPTY_FLOW, type FlowPrefs, type FlowRule, type FlowStep, type Row } from './types';

const WINDOW = { from: '2026-10-01', to: '2026-10-24' } as const;
const sessionsStack = { metric: { kind: 'uniqueCount' as const }, stack: 'source' };
const ordersMetric = { kind: 'metric' as const, metricId: 'O:revenue:SUM' };

/** The steps one after the other, each leading to the next, one column each; the last is the critical class. */
const asChain = (steps: FlowStep[]): FlowStep[] => steps.map((s, i) => ({ ...s, parent: i + 1 < steps.length ? i + 1 : null, col: i }));
const stepsFor = (prefs: FlowPrefs): FlowStep[] =>
  asChain(['S', 'O', 'C'].filter((id) => prefs.selected.includes(id)).map((id) => resolveStep(id, prefs.steps[id], model, details.get(id))!));
const tree = (over: Partial<FlowTreeControls> = {}): FlowTreeControls => ({ options: [], onAdd: () => {}, removeProblem: () => null, onRemove: () => {}, dropped: [], ...over });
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
  if (id === 'O' && unique.includes('sessions')) return [{ 'sessions__source': 'google', sessions__unique_count: 50, 'revenue | SUM': 70 }];
  if (id === 'S') return (options.column ? [{ source: 'google', 'Unique Count': 60 }, { source: 'bing', 'Unique Count': 40 }] : [{ 'Unique Count': 100 }]);
  return [{ 'revenue | SUM': 90 }];
};

const props = (over: Partial<FlowCanvasProps> = {}): FlowCanvasProps => {
  const prefs = over.prefs ?? base;
  return {
    owox: stub(answers), model, steps: stepsFor(prefs), tree: tree(), window: WINDOW, prefs, onPrefs: () => {}, details, blendables, version: 0,
    card: (cls, menu) => <div data-class-id={cls.id}>{cls.title}{menu}</div>,
    ...over,
  };
};
const icon = (title: string) => screen.getByRole('button', { name: title });
const shown = () => [...document.querySelectorAll<HTMLElement>('[data-class-id]')].map((el) => el.dataset.classId);
const view = (over: Partial<FlowCanvasProps> = {}) => <FlowCanvas {...props(over)} />;

const mres = (fact: number): MetricResult => ({ fact, compareFact: null, comparison: null, diffPct: null, plan: null, forecast: null, forecastApprox: false, status: 'near', trend: 'up', note: null, error: null });
const ordersCache: CardCache = { metrics: { 'O:revenue:SUM': mres(90), 'O:id:COUNT_DISTINCT': mres(12) }, spark: null } as unknown as CardCache;
const sparkPack = { start: '2026-10-01', values: [1, 3, 2, 5], forecastStart: null, forecast: [] };
const sparkCache: CardCache = { ...ordersCache, sparks: { 'O:id:COUNT_DISTINCT': sparkPack } } as unknown as CardCache;
const realCard: FlowCanvasProps['card'] = (cls, menu, pick) => (
  <Card cls={cls} metrics={cls.metricIds.map((id) => model.metrics.find((m) => m.id === id)!)} cache={ordersCache} details={details} comparisonOn={false} refreshing={false} onRetry={() => {}} menu={menu} {...pick} />
);

describe('AddClassButton', () => {
  const options = [
    { id: 'V', name: 'Visitors', depth: 2, problem: null },
    { id: 'A', name: 'Ad campaigns', depth: 3, problem: 'Ad campaigns and Users have no relationship. Show Visitors to connect them' },
  ];
  it('opens a menu of the classes, indented by depth, and adds one', () => {
    const onAdd = vi.fn();
    render(<AddClassButton tree={tree({ options, onAdd })} />);
    const button = screen.getByRole('button', { name: '+ Add class' });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.click(button);
    expect(screen.getByRole('menu', { name: 'Add a class' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Visitors' }).style.paddingLeft).toBe('calc(0.5rem + 2 * 1rem)');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Visitors' }));
    expect(onAdd).toHaveBeenCalledWith('V');
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('dims a class that can not be added, with its hint, and keeps the menu open', () => {
    const onAdd = vi.fn();
    render(<AddClassButton tree={tree({ options, onAdd })} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add class' }));
    const dim = screen.getByRole('menuitem', { name: /Ad campaigns/ });
    expect(dim).toHaveAttribute('aria-disabled', 'true');
    expect(dim).toHaveAccessibleDescription('Ad campaigns and Users have no relationship. Show Visitors to connect them');
    fireEvent.click(dim);
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Add a class' })).toBeInTheDocument();
  });
  it('is off when every class is shown', () => {
    render(<AddClassButton tree={tree()} />);
    const button = screen.getByRole('button', { name: '+ Add class' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'Every class of the funnel is shown');
  });
});

describe('FlowCanvas', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('shows the readable error and sends no read when a joined field has no blended name', async () => {
    const sent = vi.fn(answers);
    const bare = new Map(blendables).set('O', { ...blendables.get('O')!, blendedFields: [] });
    render(view({ owox: stub((id, o) => sent(id, o)), blendables: bare }));
    expect(await screen.findByText(/Couldn't load the funnel: Sessions: source isn't available through the join from Orders\. Include it in the join settings in OWOX\./)).toBeTruthy();
    expect(sent).not.toHaveBeenCalled();
  });

  it('shows one icon per step, named by its card, in step order, and no card until one is hovered', async () => {
    render(view());
    const icons = [...document.querySelectorAll<HTMLElement>('.gy-flow-step')];
    expect(icons.map((b) => b.getAttribute('aria-label'))).toEqual(['Sessions', 'Orders']);
    expect(icons.every((b) => b.closest('.gy-flow-head'))).toBe(true);
    expect(shown()).toEqual([]);
    expect(document.querySelector('.gy-flow-cards, .gy-flow-scroll')).toBeNull();
    expect(await screen.findByRole('group', { name: 'Funnel' })).toBeInTheDocument();
    expect(document.querySelector('.gy-flow-plot')).toContainElement(screen.getByRole('group', { name: 'Funnel' }));
  });

  it('shows a step\'s card while its icon is hovered and hides it after the linger', () => {
    vi.useFakeTimers();
    render(view());
    fireEvent.pointerEnter(icon('Sessions'));
    expect(shown()).toEqual(['S']);
    expect(document.querySelector('.gy-flow-pop')).toContainElement(document.querySelector('[data-class-id="S"]'));
    fireEvent.pointerLeave(icon('Sessions'));
    expect(shown()).toEqual(['S']);
    act(() => { vi.advanceTimersByTime(250); });
    expect(shown()).toEqual([]);
  });

  describe('the step metric', () => {
    const countStep: FlowPrefs = { ...base, steps: { ...base.steps, O: { metric: { kind: 'uniqueCount' } } } };
    const sparkCard: FlowCanvasProps['card'] = (cls, menu, pick) => (
      <Card cls={cls} metrics={cls.metricIds.map((id) => model.metrics.find((m) => m.id === id)!)} cache={sparkCache} details={details} comparisonOn={false} refreshing={false} onRetry={() => {}} menu={menu} {...pick} />
    );
    const metricBtn = () => screen.getByRole('button', { name: `Orders: ${stepsFor(countStep)[1]!.metricLabel}, show card` });

    it('pins the card with the step\'s number and sparkline on a click, and a second click, Escape or an outside click closes it', () => {
      render(view({ prefs: countStep, card: sparkCard }));
      expect(shown()).toEqual([]);
      fireEvent.click(metricBtn());
      expect(shown()).toEqual(['O']);
      expect(icon('Orders')).toHaveAttribute('aria-pressed', 'true');
      expect(document.querySelector('.gy-flow-pop .gy-big')).toHaveTextContent('12');
      expect(document.querySelector('.gy-flow-pop .gy-spark')).not.toBeNull();
      fireEvent.click(metricBtn());
      expect(shown()).toEqual([]);
      fireEvent.click(metricBtn());
      fireEvent.keyDown(document.querySelector('[data-class-id="O"]')!, { key: 'Escape' });
      expect(shown()).toEqual([]);
      fireEvent.click(metricBtn());
      fireEvent.pointerDown(document.body);
      expect(shown()).toEqual([]);
      expect(icon('Orders')).toHaveAttribute('aria-pressed', 'false');
    });

    it('does not open the card, or hide the metric button, when focus lands on the button', () => {
      render(view({ prefs: countStep, card: sparkCard }));
      metricBtn().focus();
      fireEvent.focus(metricBtn());
      expect(shown()).toEqual([]);
      fireEvent.click(metricBtn());
      expect(shown()).toEqual(['O']);
      expect(metricBtn().closest('[data-hidden]')).toBeNull();
    });

    it('lets a click on the metric under the shown card pin and unpin it', () => {
      render(view({ prefs: countStep, card: sparkCard }));
      fireEvent.pointerEnter(icon('Orders'));
      fireEvent.click(document.querySelector('.gy-flow-pop .gy-card-metric')!);
      expect(icon('Orders')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(document.querySelector('.gy-flow-pop .gy-card-metric')!);
      expect(icon('Orders')).toHaveAttribute('aria-pressed', 'false');
    });
  });

  describe('the card shown from a step', () => {
    const countStep: FlowPrefs = { ...base, steps: { ...base.steps, O: { metric: { kind: 'uniqueCount' } } } };

    it('shows the step\'s metric as its main one, even when the class key metric differs, under the step\'s label', () => {
      render(view({ prefs: countStep, card: realCard }));
      fireEvent.pointerEnter(icon('Orders'));
      const head = document.querySelector('.gy-flow-pop .gy-card-metric')!;
      expect(head).toHaveTextContent(stepsFor(countStep)[1]!.metricLabel);
      expect(head).toHaveTextContent('Count');
      expect(document.querySelector('.gy-flow-pop .gy-big')).toHaveTextContent('12');
      expect(document.querySelector('.gy-flow-pop')).toContainElement(screen.getByRole('button', { name: 'Show Revenue, 90' }));
    });

    it('changes the step\'s metric when an offered secondary metric is clicked', () => {
      const onPrefs = vi.fn();
      render(view({ prefs: countStep, card: realCard, onPrefs }));
      fireEvent.pointerEnter(icon('Orders'));
      fireEvent.click(screen.getByRole('button', { name: 'Show Revenue, 90' }));
      expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ steps: expect.objectContaining({ O: { metric: ordersMetric } }) }));
    });
  });

  it('lets the pointer cross into the card', () => {
    vi.useFakeTimers();
    render(view());
    fireEvent.pointerEnter(icon('Sessions'));
    fireEvent.pointerLeave(icon('Sessions'));
    act(() => { vi.advanceTimersByTime(100); });
    fireEvent.pointerEnter(document.querySelector('.gy-flow-pop')!);
    act(() => { vi.advanceTimersByTime(500); });
    expect(shown()).toEqual(['S']);
    fireEvent.pointerLeave(document.querySelector('.gy-flow-pop')!);
    act(() => { vi.advanceTimersByTime(250); });
    expect(shown()).toEqual([]);
  });

  it('shows the card when the icon is focused', () => {
    render(view());
    fireEvent.focus(icon('Orders'));
    expect(shown()).toEqual(['O']);
  });

  it('keeps a card on click, and a second click lets it go', () => {
    vi.useFakeTimers();
    render(view());
    fireEvent.click(icon('Sessions'));
    expect(icon('Sessions')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.pointerEnter(icon('Sessions'));
    fireEvent.pointerLeave(icon('Sessions'));
    act(() => { vi.advanceTimersByTime(500); });
    expect(shown()).toEqual(['S']);
    fireEvent.click(icon('Sessions'));
    act(() => { vi.advanceTimersByTime(500); });
    expect(icon('Sessions')).toHaveAttribute('aria-pressed', 'false');
    expect(shown()).toEqual([]);
  });

  it('keeps one card at a time', () => {
    render(view());
    fireEvent.click(icon('Sessions'));
    fireEvent.click(icon('Orders'));
    expect(icon('Sessions')).toHaveAttribute('aria-pressed', 'false');
    expect(icon('Orders')).toHaveAttribute('aria-pressed', 'true');
    expect(shown()).toEqual(['O']);
  });

  it('lets a card go on Escape and puts focus back on its icon', () => {
    render(view());
    fireEvent.click(icon('Sessions'));
    fireEvent.keyDown(document.querySelector('[data-class-id="S"]')!, { key: 'Escape' });
    expect(shown()).toEqual([]);
    expect(icon('Sessions')).toHaveFocus();
    expect(icon('Sessions')).toHaveAttribute('aria-pressed', 'false');
  });

  it('never moves an icon when a card is shown or kept', () => {
    render(view());
    const lefts = () => [...document.querySelectorAll<HTMLElement>('.gy-flow-step')].map((b) => b.style.left);
    const before = lefts();
    expect(before.every((l) => l !== '')).toBe(true);
    fireEvent.click(icon('Sessions'));
    fireEvent.pointerEnter(icon('Orders'));
    expect(lefts()).toEqual(before);
  });

  it('spreads the steps over the plot and centres each icon on its column, inside the plot', async () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ left: 0, width: 336, top: 0, right: 336, bottom: 0, height: 0, x: 0, y: 0, toJSON() {} }) as DOMRect);
    try {
      render(view());
      await screen.findByRole('group', { name: 'Funnel' });
      expect(document.querySelector('[data-flow-node="0|google"]')).toHaveAttribute('x', '0');
      expect(document.querySelector('[data-flow-node^="1|"]')).toHaveAttribute('x', '320');
      expect(icon('Sessions').style.left).toBe('0px');
      expect(icon('Orders').style.left).toBe('296px');
    } finally { spy.mockRestore(); }
  });

  describe('step labels', () => {
    const rect = (l: number, w: number) => ({ left: l, top: 0, width: w, height: 0, right: l + w, bottom: 0, x: l, y: 0, toJSON() {} }) as DOMRect;
    const wide = () => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('gy-flow-plot') ? rect(0, 1000) : rect(0, 0);
    });
    const label = (title: string) => document.querySelector<HTMLElement>(`.gy-flow-label[data-step="${title}"]`)!;

    it('shows each step\'s title and metric with no hover', () => {
      render(view());
      expect(label('Sessions')).toHaveTextContent('Sessions');
      expect(label('Sessions')).toHaveTextContent(stepsFor(base)[0]!.metricLabel);
      expect(label('Orders')).toHaveTextContent(stepsFor(base)[1]!.metricLabel);
    });

    it('puts a mirrored step\'s label on the left and the others on the right', async () => {
      const spy = wide();
      try {
        render(view());
        await screen.findByRole('group', { name: 'Funnel' });
        expect(label('Sessions')).toHaveAttribute('data-side', 'right');
        expect(label('Orders')).toHaveAttribute('data-side', 'left');
        fireEvent.click(icon('Orders'));
        expect(document.querySelector('.gy-flow-pop')).toHaveAttribute('data-flip');
        fireEvent.click(icon('Orders'));
        fireEvent.click(icon('Sessions'));
        expect(document.querySelector('.gy-flow-pop')).not.toHaveAttribute('data-flip');
      } finally { spy.mockRestore(); }
    });

    it('limits a label to the room before the next icon, so labels do not overlap', async () => {
      const spy = wide();
      try {
        const [sess, ord] = stepsFor(base);
        const steps = asChain([sess!, ord!, { ...ord!, classId: 'C', martId: 'C', title: 'Customers', stack: null }]);
        const more = new Map(blendables).set('O', { availableSources: [
          { aliasPath: 'sessions', dataMartId: 'S', title: 'Sessions', isAccessibleForReporting: true },
          { aliasPath: 'customers', dataMartId: 'C', title: 'Customers', isAccessibleForReporting: true },
        ], mainUniqueCountKeyFields: ['id'], blendedFields: blendables.get('O')!.blendedFields });
        render(view({ steps, blendables: more }));
        await screen.findByRole('group', { name: 'Funnel' });
        const left = (el: HTMLElement) => parseFloat(el.style.left);
        const max = (t: string) => parseFloat(label(t).style.maxWidth);
        const order = steps.map((st) => st.title);
        const at = order.map((t) => left(icon(t))), mx = order.map((t) => max(t));
        // 1000px plot, 16px rem: icons at 0, 480, 960. The cap is 352 - 28 - 40 - 10 - 42 = 232.
        expect(at).toEqual([0, 480, 960]);
        expect(mx[0]).toBe(232);
        // Orders faces right, toward Customers whose label faces left: (960 - 530 - 12 - 10) / 2
        expect(mx[1]).toBe(204);
        // Customers faces left toward Orders: (950 - 520 - 12 - 10) / 2
        expect(mx[2]).toBe(204);
      } finally { spy.mockRestore(); }
    });

    it('splits the room between two facing labels so 0.75rem stays between them', async () => {
      const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('gy-flow-plot') ? rect(0, 400) : rect(0, 0);
      });
      try {
        render(view());
        await screen.findByRole('group', { name: 'Funnel' });
        // 400px plot: icons at 0 and 360; Orders (360) faces left, Sessions faces right.
        // Sessions' text starts at 50 and Orders' ends at 350: 300 apart, less 0.75rem = 288; each gets half, 144 (under the 232 cap).
        expect(label('Sessions').style.maxWidth).toBe('144px');
        expect(label('Orders').style.maxWidth).toBe('144px');
        // texts: 50..194 and 206..350, 12px apart
      } finally { spy.mockRestore(); }
    });

    it('hides the shown step\'s label, and hovering a label shows the card', async () => {
      render(view());
      expect(label('Sessions')).not.toHaveAttribute('data-hidden');
      fireEvent.pointerEnter(label('Sessions'));
      expect(shown()).toEqual(['S']);
      expect(label('Sessions')).toHaveAttribute('data-hidden');
      expect(label('Orders')).not.toHaveAttribute('data-hidden');
    });

    it('never lets a label run past the card head, even in a wide plot with two steps', async () => {
      const spy = wide();
      try {
        render(view());
        await screen.findByRole('group', { name: 'Funnel' });
        expect(label('Sessions').style.maxWidth).toBe('232px');
        expect(label('Orders').style.maxWidth).toBe('232px');
      } finally { spy.mockRestore(); }
    });
  });

  describe('card placement', () => {
    const rect = (l: number, t: number, w: number, h: number) => ({ left: l, top: t, width: w, height: h, right: l + w, bottom: t + h, x: l, y: t, toJSON() {} }) as DOMRect;
    const place = (last: boolean) => {
      const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('gy-flow-plot')) return rect(0, 0, 1000, 300);
        if (this.classList.contains('gy-flow-pop')) return rect(parseFloat(this.style.left) || 0, parseFloat(this.style.top) || 0, 352, 120);
        if (this.classList.contains('gy-logo')) {
          const pop = this.closest<HTMLElement>('.gy-flow-pop')!;
          const l = parseFloat(pop.style.left) || 0, t = parseFloat(pop.style.top) || 0;
          return rect(pop.hasAttribute('data-flip') ? l + 352 - 14 - 40 : l + 14, t + 14, 40, 40);
        }
        return rect(0, 0, 0, 0);
      });
      const card = (cls: { id: string; title: string }, menu: React.ReactNode) => <div data-class-id={cls.id}><span className="gy-logo" />{cls.title}{menu}</div>;
      render(view({ card }));
      fireEvent.click(icon(last ? 'Orders' : 'Sessions'));
      return spy;
    };

    it('puts the card so its icon covers the step icon', async () => {
      const spy = place(false);
      try {
        await screen.findByRole('group', { name: 'Funnel' });
        const pop = document.querySelector<HTMLElement>('.gy-flow-pop')!;
        expect(pop.style.left).toBe(`${parseFloat(icon('Sessions').style.left) - 14}px`);
        expect(pop.style.top).toBe('-14px');
        expect(pop).not.toHaveAttribute('data-flip');
      } finally { spy.mockRestore(); }
    });

    it('mirrors the card at the right edge, its icon at its right end', async () => {
      const spy = place(true);
      try {
        await screen.findByRole('group', { name: 'Funnel' });
        const pop = document.querySelector<HTMLElement>('.gy-flow-pop')!;
        expect(pop).toHaveAttribute('data-flip');
        expect(pop.style.left).toBe(`${parseFloat(icon('Orders').style.left) + 40 + 14 - 352}px`);
        expect(pop.style.top).toBe('-14px');
      } finally { spy.mockRestore(); }
    });

    it('keeps the shown step icon above the card', () => {
      const spy = place(false);
      try {
        expect(icon('Sessions')).toHaveAttribute('aria-expanded', 'true');
        expect(icon('Orders')).toHaveAttribute('aria-expanded', 'false');
      } finally { spy.mockRestore(); }
    });
  });

  it('drops a kept card whose class is no longer a step', () => {
    const { rerender } = render(view());
    fireEvent.click(icon('Sessions'));
    rerender(view({ steps: stepsFor(base).slice(1) }));
    expect(shown()).not.toContain('S');
    rerender(view());
    expect(shown()).toEqual([]);
  });

  it('hides a hover-shown card once a mouse choice in its step menu closes the menu', () => {
    vi.useFakeTimers();
    render(view());
    fireEvent.pointerEnter(icon('Sessions'));
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    fireEvent.pointerLeave(icon('Sessions'));
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stack by' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'No stacking' }));
    act(() => { vi.advanceTimersByTime(500); });
    expect(shown()).toEqual([]);
  });

  it('opens the step menu from a shown card and keeps the card shown while it is open', async () => {
    vi.useFakeTimers();
    const onPrefs = vi.fn();
    render(view({ onPrefs }));
    fireEvent.pointerEnter(icon('Sessions'));
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    fireEvent.pointerLeave(icon('Sessions'));
    act(() => { vi.advanceTimersByTime(500); });
    expect(shown()).toEqual(['S']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stack by' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'No stacking' }));
    expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ steps: expect.objectContaining({ S: { metric: { kind: 'uniqueCount' } } }) }));
  });

  it('closes the open menu when the rules change', async () => {
    const { rerender } = render(view());
    fireEvent.pointerEnter(icon('Sessions'));
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    expect(screen.getByRole('menu', { name: 'Sessions step' })).toBeInTheDocument();
    const rule: FlowRule = { classId: 'S', field: 'source', operator: 'eq', value: 'google', slice: false };
    rerender(view({ prefs: { ...base, rules: [rule] } }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('keeps the menu open while nothing in the flow changes', async () => {
    const { rerender } = render(view());
    fireEvent.pointerEnter(icon('Sessions'));
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    rerender(view());
    expect(screen.getByRole('menu', { name: 'Sessions step' })).toBeInTheDocument();
  });

  it('sends a step menu choice to onPrefs', async () => {
    const onPrefs = vi.fn();
    render(view({ onPrefs }));
    fireEvent.pointerEnter(icon('Sessions'));
    fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Stack by' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'No stacking' }));
    expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ steps: expect.objectContaining({ S: { metric: { kind: 'uniqueCount' } } }) }));
  });

  it('collapses a node from its menu and draws the band of a collapsed one', async () => {
    const onPrefs = vi.fn();
    const { rerender } = render(view({ onPrefs }));
    fireEvent.click(await screen.findByLabelText(/Sessions · Count by source: google/));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Collapse' }));
    expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ collapsed: [{ classId: 'S', key: 'google' }] }));
    expect(document.querySelector('[data-flow-band]')).toBeNull();
    rerender(view({ prefs: { ...base, collapsed: [{ classId: 'S', key: 'google' }] } }));
    await waitFor(() => expect(document.querySelector('[data-flow-band="0|google"]')).toBeTruthy());
  });

  it('adds a rule from a node menu', async () => {
    const onPrefs = vi.fn();
    render(view({ onPrefs }));
    fireEvent.click(await screen.findByLabelText(/Sessions · Count by source: bing/));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Exclude bing' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Slice' }));
    expect(onPrefs).toHaveBeenCalledWith(expect.objectContaining({ rules: [{ classId: 'S', field: 'source', operator: 'neq', value: 'bing', slice: true }] }));
  });

  it('leaves a rule on a class that is not a step out of every read, and dims its chip', async () => {
    const reads: Reads = [];
    const rule: FlowRule = { classId: 'C', field: 'name', operator: 'eq', value: 'zed', slice: false };
    const prefs = { ...base, rules: [rule] };
    render(view({ prefs, owox: stub(answers, reads) }));
    await screen.findByRole('group', { name: 'Funnel' });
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
      expect(await screen.findByText('A funnel needs values of 0 or more; a step has negative values.')).toBeInTheDocument();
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
      await screen.findByRole('group', { name: 'Funnel' });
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
    await screen.findByRole('group', { name: 'Funnel' });
    hold = new Promise(() => {});
    rerender(view({ owox, prefs: { ...base, steps: { S: sessionsStack, O: { metric: { kind: 'uniqueCount' } } } } }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByRole('group', { name: 'Funnel' })).toBeInTheDocument();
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
    await screen.findByRole('group', { name: 'Funnel' });
    hold = new Promise(() => {});
    rerender(view({ owox, prefs: { ...base, steps: { S: { metric: { kind: 'uniqueCount' } }, O: { metric: ordersMetric } } } }));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('group', { name: 'Funnel' })).toBeNull();
  });

  it('draws no chart when every step folds to nothing', async () => {
    render(view({ prefs: { ...base, steps: { S: { metric: { kind: 'uniqueCount' } }, O: { metric: ordersMetric } } }, owox: stub((id) => (id === 'O' ? [{ 'revenue | SUM': 0 }] : [{ 'Unique Count': 0 }])) }));
    await screen.findByText('A step has no positive values to draw.');
    expect(document.querySelector('.gy-flow-plot svg[role="group"]')).toBeNull();
  });

  describe('a tree of steps', () => {
    const [sess, ord] = stepsFor(base);
    const custStep: FlowStep = { ...sess!, classId: 'C', martId: 'C', title: 'Customers', dateField: null, stack: { path: 'name', label: 'Name', boolean: false } };
    const tree = [{ ...sess!, parent: 2, col: 0 }, { ...custStep, parent: 2, col: 0 }, { ...ord!, parent: null, col: 1 }];
    const both = new Map(blendables).set('O', { availableSources: [
      { aliasPath: 'sessions', dataMartId: 'S', title: 'Sessions', isAccessibleForReporting: true },
      { aliasPath: 'customers', dataMartId: 'C', title: 'Customers', isAccessibleForReporting: true },
    ], mainUniqueCountKeyFields: ['id'], blendedFields: [...blendables.get('O')!.blendedFields, { name: 'customers__name', aliasPath: 'customers', originalFieldName: 'name' }] });

    it('reads one link per step and its parent', async () => {
      const reads: Reads = [];
      render(view({ steps: tree, blendables: both, owox: stub(answers, reads) }));
      await waitFor(() => expect(reads).toHaveLength(5));
      const columns = (r: Reads[number]) => JSON.stringify(r.options.column ?? []);
      const links = reads.filter((r) => columns(r).includes('__'));
      expect(reads.filter((r) => !columns(r).includes('__'))).toHaveLength(3);
      expect(links).toHaveLength(2);
      expect(links.some((r) => columns(r).includes('sessions__source') && columns(r).includes('customers__name'))).toBe(false);
      expect(links.some((r) => columns(r).includes('customers__name'))).toBe(true);
    });

    it('the critical class has no Collapse', async () => {
      const stacked: FlowPrefs = { ...base, steps: { S: sessionsStack, O: { metric: ordersMetric, stack: 'status' } } };
      const rows = (id: string, o: Record<string, unknown>): Row[] => (id === 'O' && o.column
        ? ((o.uniqueCount as string[] | undefined)?.includes('sessions') ? [{ sessions__source: 'google', status: 'paid', sessions__unique_count: 50, 'revenue | SUM': 70 }] : [{ status: 'paid', 'revenue | SUM': 90 }])
        : answers(id, o));
      render(view({ prefs: stacked, owox: stub(rows) }));
      await screen.findByRole('group', { name: 'Funnel' });
      fireEvent.click(await screen.findByLabelText(/Orders · Revenue by status: paid/));
      expect(screen.getByRole('menuitem', { name: 'Exclude paid' })).toBeTruthy();
      expect(screen.queryByRole('menuitem', { name: 'Collapse' })).toBeNull();
    });
  });

  it('makes the last step\'s node inert: no menu to open', async () => {
    render(view());
    await screen.findByRole('group', { name: 'Funnel' });
    const last = document.querySelector('[data-flow-node^="1|"]')!;
    expect(last).not.toHaveAttribute('role', 'button');
    expect(last).not.toHaveAttribute('aria-haspopup');
    expect(document.querySelector('[data-flow-node="0|google"]')).toHaveAttribute('aria-haspopup', 'menu');
  });

  describe('a tree of steps', () => {
    const more = new Map(blendables).set('O', { availableSources: [
      { aliasPath: 'sessions', dataMartId: 'S', title: 'Sessions', isAccessibleForReporting: true },
      { aliasPath: 'customers', dataMartId: 'C', title: 'Customers', isAccessibleForReporting: true },
    ], mainUniqueCountKeyFields: ['id'], blendedFields: blendables.get('O')!.blendedFields });
    /** Sessions and Customers share column 0 and both lead to Orders, the critical class, in column 1. */
    const treeSteps = (): FlowStep[] => {
      const [sess, ord] = stepsFor(base);
      return [{ ...sess!, parent: 2, col: 0 }, { ...ord!, classId: 'C', martId: 'C', title: 'Customers', stack: null, parent: 2, col: 0 }, { ...ord!, parent: null, col: 1 }];
    };
    const wide = () => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('gy-flow-plot') ? ({ left: 0, top: 0, width: 600, height: 0, right: 600, bottom: 0, x: 0, y: 0, toJSON() {} } as DOMRect) : ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} } as DOMRect);
    });
    const treeAnswers = (id: string, o: Record<string, unknown>): Row[] => {
      const unique = (o.uniqueCount as string[] | undefined) ?? [];
      if (id === 'O' && unique.includes('customers')) return [{ customers__unique_count: 20, 'revenue | SUM': 70 }];
      return answers(id, o);
    };

    it('puts the second head of a column at its block, HEAD_H above it', async () => {
      const spy = wide();
      try {
        render(view({ steps: treeSteps(), blendables: more, owox: stub(treeAnswers) }));
        await screen.findByRole('group', { name: 'Funnel' });
        const blockTop = (step: number) => Math.min(...[...document.querySelectorAll(`[data-flow-node^="${step}|"]`)].map((n) => parseFloat(n.getAttribute('y')!)));
        expect(blockTop(0)).toBe(HEAD_H);
        expect(blockTop(1)).toBeGreaterThan(blockTop(0));
        expect(icon('Sessions').style.top).toBe(`${blockTop(0) - HEAD_H}px`);
        expect(icon('Customers').style.top).toBe(`${blockTop(1) - HEAD_H}px`);
      } finally { spy.mockRestore(); }
    });

    it('offers Collapse on both non-critical steps and not on the critical class', async () => {
      render(view({ steps: treeSteps(), blendables: more, owox: stub(treeAnswers) }));
      await screen.findByRole('group', { name: 'Funnel' });
      for (const step of [0, 1]) {
        fireEvent.click(document.querySelector(`[data-flow-node^="${step}|"]`)!);
        expect(screen.getByRole('menuitem', { name: 'Collapse' })).toBeTruthy();
        fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      }
      expect(document.querySelector('[data-flow-node^="2|"]')).not.toHaveAttribute('aria-haspopup');
    });

    it('is tall enough for its tallest column while the flow loads', () => {
      render(view({ steps: treeSteps(), blendables: more, owox: { dataMarts: { traverseData: () => new Promise(() => {}) } } as unknown as OwoxLike }));
      const plot = document.querySelector<HTMLElement>('.gy-flow-plot')!;
      expect(plot).toHaveAttribute('data-pending');
      // two heads in column 0: the second starts HEAD_H + 160 below the first and takes HEAD_H
      expect(plot.style.paddingTop).toBe(`${HEAD_H + 160 + HEAD_H}px`);
      expect(icon('Customers').style.top).toBe(`${HEAD_H + 160}px`);
    });
  });

  describe('the tree controls', () => {
    it('gives every step but the critical class Remove from funnel, dimmed with its reason', () => {
      const onRemove = vi.fn();
      render(view({ tree: tree({ onRemove, removeProblem: (id) => (id === 'S' ? 'A funnel needs 2 or more classes' : null) }) }));
      fireEvent.pointerEnter(icon('Sessions'));
      fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
      const dim = screen.getByRole('menuitem', { name: /Remove from funnel/ });
      expect(dim).toHaveAttribute('aria-disabled', 'true');
      expect(dim).toHaveAccessibleDescription('A funnel needs 2 or more classes');
      fireEvent.click(dim);
      expect(onRemove).not.toHaveBeenCalled();
      fireEvent.keyDown(screen.getByRole('menu', { name: 'Sessions step' }), { key: 'Escape' });
      fireEvent.pointerEnter(icon('Orders'));
      fireEvent.click(screen.getByRole('button', { name: 'Orders step' }));
      expect(screen.queryByRole('menuitem', { name: /Remove from funnel/ })).toBeNull();
    });

    it('removes a step by its class id', () => {
      const onRemove = vi.fn();
      render(view({ tree: tree({ onRemove }) }));
      fireEvent.pointerEnter(icon('Sessions'));
      fireEvent.click(screen.getByRole('button', { name: 'Sessions step' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from funnel' }));
      expect(onRemove).toHaveBeenCalledWith('S');
    });

    it('notes the classes a saved choice lost', () => {
      render(view({ tree: tree({ dropped: ['Ad campaigns', 'Emails'] }) }));
      expect(screen.getByText('Not shown any more: Ad campaigns, Emails')).toBeInTheDocument();
    });
  });

  it('shows the error and a Retry that reads again', async () => {
    let fail = true;
    render(view({ owox: stub((id, o) => { if (fail && id === 'S') throw new Error('boom'); return answers(id, o); }) }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the funnel: boom");
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('group', { name: 'Funnel' })).toBeInTheDocument();
  });
});
