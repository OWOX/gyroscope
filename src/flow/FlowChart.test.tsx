import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FlowChart } from './FlowChart';
import type { FlowData } from './fold';
import { TOTAL_KEY } from './keys';
import type { FlowStep } from './types';

const sessionsStep: FlowStep = { classId: 'S', martId: 'S', title: 'Sessions', metric: { kind: 'uniqueCount' }, measure: null, metricLabel: 'Count unique', unit: 'Sessions', dateField: 'date', stack: { path: 'source', label: 'Source', boolean: false }, parent: 1, col: 0 };
const ordersStep: FlowStep = { classId: 'O', martId: 'O', title: 'Orders', metric: { kind: 'metric', metricId: 'O:revenue:SUM' }, measure: { field: 'revenue', fn: 'SUM' }, metricLabel: 'Sum of Revenue', unit: 'Revenue', dateField: 'date', stack: null, parent: null, col: 1 };
const steps = [sessionsStep, ordersStep];
const data: FlowData = { steps: [[{ key: 'google', value: 60 }, { key: 'bing', value: 40 }], [{ key: TOTAL_KEY, value: 30 }]], links: [[{ source: 'google', target: TOTAL_KEY, from: 50, to: 20 }], []], negative: false, capped: false, empty: false };
const chart = (over: Partial<Parameters<typeof FlowChart>[0]> = {}) => <FlowChart data={data} steps={steps} xs={[0, 300]} width={320} collapsed={new Set()} onNode={() => {}} {...over} />;

describe('FlowChart', () => {
  it('names a stacked node, an unstacked node and a ribbon on hover', () => {
    render(chart());
    fireEvent.pointerEnter(document.querySelector('[data-flow-node="0|google"]')!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Sessions · Count unique by Source: google, 60 Sessions (60%)');
    fireEvent.pointerEnter(document.querySelector(`[data-flow-node="1|${TOTAL_KEY}"]`)!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Orders · Sum of Revenue: 30 Revenue');
    fireEvent.pointerEnter(document.querySelector('[data-flow-link]')!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('google → Orders: 50 Sessions · 20 Revenue');
    fireEvent.pointerLeave(document.querySelector('[data-flow-link]')!);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('closes the hover box when its node goes away', () => {
    const { rerender } = render(chart());
    fireEvent.pointerEnter(document.querySelector('[data-flow-node="0|bing"]')!);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    rerender(chart({ data: { ...data, steps: [[{ key: 'google', value: 60 }], data.steps[1]!] } }));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('keeps the hover box when the parent re-renders with the same layout', () => {
    const { rerender } = render(chart());
    fireEvent.pointerEnter(document.querySelector('[data-flow-node="0|bing"]')!);
    rerender(chart({ xs: [0, 300] }));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
  });

  it('draws a collapsed node as a square band and hides its ribbons', () => {
    render(chart({ collapsed: new Set(['0|google']) }));
    expect(document.querySelector('[data-flow-band="0|google"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-flow-link]')).toHaveLength(0);
  });

  it('wraps the screen-reader table in a collapsing div', () => {
    render(chart());
    const table = document.querySelector('table')!;
    expect(table).not.toHaveClass('gy-sr-only');
    expect(table.parentElement).toHaveClass('gy-sr-only');
  });

  it('keeps the hover text but is not a button for a node that cannot open', () => {
    render(chart({ canOpen: (s) => s === 0 }));
    const dead = document.querySelector(`[data-flow-node="1|${TOTAL_KEY}"]`)!;
    expect(dead).not.toHaveAttribute('role', 'button');
    expect(dead).not.toHaveAttribute('tabindex');
    expect(dead).not.toHaveAttribute('aria-haspopup');
    fireEvent.pointerEnter(dead);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Orders · Sum of Revenue: 30 Revenue');
    expect(document.querySelector('[data-flow-node="0|google"]')).toHaveAttribute('aria-haspopup', 'menu');
  });

  it('opens a node menu by click, Enter and Space', () => {
    const onNode = vi.fn();
    render(chart({ onNode }));
    const n = document.querySelector('[data-flow-node="0|google"]')!;
    fireEvent.click(n); fireEvent.keyDown(n, { key: 'Enter' }); fireEvent.keyDown(n, { key: ' ' });
    expect(onNode).toHaveBeenCalledTimes(3);
    expect(onNode).toHaveBeenCalledWith(0, 'google', n);
    expect(n).toHaveAttribute('role', 'button');
    expect(n).toHaveAttribute('aria-haspopup', 'menu');
  });

  it('makes the SVG as tall as its layout and lists the ribbons for screen readers', () => {
    render(chart());
    const svg = screen.getByRole('group', { name: 'Funnel' });
    expect(Number(svg.getAttribute('height'))).toBeGreaterThanOrEqual(360);
    expect(svg.getAttribute('width')).toBe('320');
    expect(screen.getByRole('table', { hidden: true })).toHaveTextContent('Sessions → Orders');
  });

  it('hands its blocks to onLayout', () => {
    const onLayout = vi.fn();
    render(chart({ onLayout }));
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(onLayout.mock.calls[0]![0]).toHaveLength(2);
  });
});
