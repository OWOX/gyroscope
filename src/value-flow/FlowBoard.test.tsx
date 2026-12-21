import { cleanup, createEvent, fireEvent, render, screen, within } from '../test-host';
import { vi } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { FlowBoard } from './FlowBoard';
import { depths, leadsTo, unplaced } from './tree';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const mart = (id: string) => fxMart(id, [pk(`${id}_id`), fxField('date', 'DATE')], [], `${id}_id`);
const ids = ['ads', 'emails', 'visitors', 'users', 'partners', 'revenue', 'tickets', 'spare'];
const graph = fxGraph(ids.map(mart));

const metric = (martId: string, name: string, over: Partial<FlowMetric> = {}): FlowMetric => ({
  id: `${martId}:${martId}_id:COUNT_DISTINCT`, name,
  fact: { martId, measure: { field: `${martId}_id`, fn: 'COUNT_DISTINCT' }, dateField: 'date', kind: 'flow', alias: name },
  plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false, ...over,
});
const cls = (id: string, name: string, order: number, over: Partial<FlowClass> = {}): FlowClass => ({ id, name, entityMartId: id, order, metrics: [metric(id, `${name} metric`)], dimensions: [], ...over });
const link = (from: string, to: string) => ({ id: `${from}-${to}`, from: { classId: from, metricId: null }, to: { classId: to, metricId: null }, name: '' });

/** Ad campaigns and Emails lead to Visitors, Visitors to Users, Users and Partners to Revenue; Support tickets is not placed. */
const flow: FlowSettings = {
  classes: [
    cls('ads', 'Ad campaigns', 0), cls('emails', 'Emails', 1), cls('visitors', 'Visitors', 0),
    cls('users', 'Users', 0, { metrics: [metric('users', 'New users', { recommended: true })], dimensions: ['country', 'plan'] }),
    cls('partners', 'Partners', 1, { dimensions: ['country'] }),
    cls('revenue', 'Revenue', 0, { metrics: [metric('revenue', 'Net revenue')] }),
    cls('tickets', 'Support tickets', 0),
  ],
  links: [link('ads', 'visitors'), link('emails', 'visitors'), link('visitors', 'users'), link('users', 'revenue'), link('partners', 'revenue')],
};

const dataTransfer = () => ({ setData: vi.fn(), getData: vi.fn(), effectAllowed: '', dropEffect: '' });
const el = (name: string) => screen.getByRole('treeitem', { name: new RegExp(`^${name}`) });

const setup = (over: { flow?: FlowSettings; criticalId?: string | null; readOnly?: boolean } = {}) => {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  render(
    <FlowBoard
      flow={over.flow ?? flow} target="revenue:revenue_id:COUNT_DISTINCT" criticalId={over.criticalId === undefined ? 'revenue' : over.criticalId} graph={graph} warnings={[]}
      readOnly={over.readOnly ?? false} selectedId={null} martIcons={{}} onSelect={onSelect} onChange={onChange}
    />,
  );
  return { onChange, onSelect };
};

const drag = (from: HTMLElement, to: HTMLElement, y = 0) => {
  const dt = dataTransfer();
  fireEvent.dragStart(from, { dataTransfer: dt });
  // jsdom has no DragEvent, so the pointer position is set on the event by hand
  for (const make of [createEvent.dragOver, createEvent.drop]) {
    const ev = make(to, { dataTransfer: dt });
    Object.defineProperty(ev, 'clientY', { value: y });
    fireEvent(to, ev);
  }
  fireEvent.dragEnd(from, { dataTransfer: dt });
};

const next = (onChange: ReturnType<typeof vi.fn>) => onChange.mock.calls[0]![0] as FlowSettings;

it('places cards by distance from the critical class', () => {
  setup();
  const col = (name: string) => (el(name).parentElement as HTMLElement).style.gridColumnStart;
  expect([col('Ad campaigns'), col('Visitors'), col('Users'), col('Revenue')]).toEqual(['1', '2', '3', '4']);
});

it('draws a direction bar from "Starts here" to the critical class', () => {
  setup();
  const bar = document.querySelector('.gy-vf-dir') as HTMLElement;
  expect(within(bar).getByText('Starts here')).toBeInTheDocument();
  expect(within(bar).getByText('Revenue')).toBeInTheDocument();
  expect(bar.querySelector('.gy-vf-dirline')).toHaveAttribute('aria-hidden', 'true');
});

it('dropping a card on another makes it lead there', () => {
  const { onChange } = setup();
  drag(el('Partners'), el('Visitors'));
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
});

it('refuses a drop that would make a loop and says why', () => {
  const { onChange } = setup();
  drag(el('Users'), el('Ad campaigns'));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('status')).toHaveTextContent('This would make a loop');
});

it('while dragging, the dragged branch dims and the card under the pointer says where it leads', () => {
  setup();
  const dt = dataTransfer();
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  expect(['Visitors', 'Ad campaigns', 'Emails'].map((n) => el(n).hasAttribute('data-dim'))).toEqual([true, true, true]);
  expect(el('Users')).not.toHaveAttribute('data-dim');
  fireEvent.dragOver(el('Partners'), { dataTransfer: dt });
  expect(el('Partners')).toHaveAttribute('data-drop');
  expect(within(el('Partners')).getByText('Leads to Partners')).toBeInTheDocument();
  fireEvent.dragEnd(el('Visitors'));
  expect(el('Visitors')).not.toHaveAttribute('data-dim');
  expect(screen.queryByText('Leads to Partners')).toBeNull();
});

it('the critical class card cannot be dragged', () => {
  setup();
  expect(el('Revenue')).not.toHaveAttribute('draggable');
  expect(el('Users')).toHaveAttribute('draggable', 'true');
});

const canvas = () => document.querySelector('.gy-vf-canvas') as HTMLElement;

it('dropping on the free zone takes the class and its causes out of the tree', () => {
  const { onChange } = setup();
  const dt = dataTransfer();
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  const zone = screen.getByRole('region', { name: 'Not in the tree yet' });
  fireEvent.dragOver(zone, { dataTransfer: dt });
  fireEvent.drop(zone, { dataTransfer: dt });
  const out = next(onChange);
  expect(unplaced(out, 'revenue').map((c) => c.id).sort()).toEqual(['ads', 'emails', 'tickets', 'visitors']);
  expect(out.links.map((l) => l.id)).toContain('ads-visitors');
  expect(leadsTo(out, 'visitors')).toBeNull();
  expect(depths(out, 'revenue').has('users')).toBe(true);
});

it('a drop anywhere on the canvas outside a placed card takes the class out of the tree', () => {
  const { onChange } = setup();
  const dt = dataTransfer();
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  fireEvent.dragOver(screen.getByRole('tree', { name: 'Value tree' }), { dataTransfer: dt });
  fireEvent.drop(screen.getByRole('tree', { name: 'Value tree' }), { dataTransfer: dt });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(leadsTo(next(onChange), 'visitors')).toBeNull();
});

it('a drop on a placed card links it and does not also unlink it from the canvas', () => {
  const { onChange } = setup();
  drag(el('Partners'), el('Visitors'));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
});

it('the critical class is never unlinked by a drop on the canvas', () => {
  const { onChange } = setup();
  fireEvent.drop(canvas(), { dataTransfer: { ...dataTransfer(), getData: () => 'revenue' } });
  expect(onChange).not.toHaveBeenCalled();
});

it('the free zone shows a dashed outline while a drop on the canvas is possible and the pointer is off the cards', () => {
  setup();
  const zone = screen.getByRole('region', { name: 'Not in the tree yet' });
  const dt = dataTransfer();
  expect(zone).not.toHaveAttribute('data-drop');
  fireEvent.dragStart(el('Visitors'), { dataTransfer: dt });
  expect(zone).not.toHaveAttribute('data-drop');
  fireEvent.dragOver(canvas(), { dataTransfer: dt });
  expect(zone).toHaveAttribute('data-drop');
  fireEvent.dragOver(el('Users'), { dataTransfer: dt });
  expect(zone).not.toHaveAttribute('data-drop');
  fireEvent.dragEnd(el('Visitors'));
  expect(zone).not.toHaveAttribute('data-drop');
});

it('the free zone shows no outline when the dragged class is already free', () => {
  setup();
  const dt = dataTransfer();
  fireEvent.dragStart(screen.getByRole('button', { name: 'Support tickets' }), { dataTransfer: dt });
  fireEvent.dragOver(canvas(), { dataTransfer: dt });
  expect(screen.getByRole('region', { name: 'Not in the tree yet' })).not.toHaveAttribute('data-drop');
});

it('a drop on a card\'s + button or on its wrapper links the class and does not unlink it', () => {
  const { onChange } = setup();
  drag(el('Partners'), screen.getByRole('button', { name: 'Add a class that leads to Visitors' }));
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('visitors');
  onChange.mockClear();
  drag(el('Partners'), el('Users').parentElement as HTMLElement);
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(leadsTo(next(onChange), 'partners')?.to.classId).toBe('users');
});

it('the free zone holds the dashed Add class card, and the toolbar has no Add class button', () => {
  setup();
  const zone = screen.getByRole('region', { name: 'Not in the tree yet' });
  expect(within(zone).getByRole('button', { name: '+ Add class' })).toHaveClass('gy-vf-add');
  expect(screen.getAllByRole('button', { name: '+ Add class' })).toHaveLength(1);
  expect(document.querySelector('.gy-vf-bar')!.querySelector('.gy-vf-addwrap')).toBeNull();
  expect(zone.querySelector('h4')).toBeNull();
  expect(canvas()).toContainElement(zone);
});

it('the free zone is there for an editor even when every class is placed', () => {
  const all: FlowSettings = { ...flow, classes: flow.classes.filter((c) => c.id !== 'tickets') };
  setup({ flow: all });
  const zone = screen.getByRole('region', { name: 'Not in the tree yet' });
  expect(screen.queryByRole('list')).toBeNull();
  expect(within(zone).getByRole('button', { name: '+ Add class' })).toBeInTheDocument();
});

it('a tray card counts the classes that come with it', () => {
  const { onChange } = setup();
  drag(el('Visitors'), screen.getByRole('region', { name: 'Not in the tree yet' }));
  const out = next(onChange);
  expect(out.links.find((l) => l.from.classId === 'visitors')).toBeUndefined();
  cleanup();
  setup({ flow: out });
  const list = screen.getByRole('list');
  const cards = within(list).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
  expect(cards).toEqual(['Visitors', 'Support tickets']);
  expect(within(list).getByText('+2 causes')).toBeInTheDocument();
  expect(within(list).queryByText(/\+\d+ cause/, { selector: '[aria-label="Support tickets"] *' })).toBeNull();
});

it('dropping a tray card on a class puts it in the tree', () => {
  const { onChange } = setup();
  drag(screen.getByRole('button', { name: 'Support tickets' }), el('Users'));
  expect(leadsTo(next(onChange), 'tickets')?.to.classId).toBe('users');
});

it('the upper and lower thirds of a sibling reorder; the middle leads to it', () => {
  const { onChange } = setup();
  const target = el('Emails');
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 90, bottom: 190, left: 0, right: 0, width: 0, x: 0, y: 100, toJSON() {} } as DOMRect);
  drag(el('Ad campaigns'), target, 185);
  const after = next(onChange);
  expect(after.classes.find((c) => c.id === 'emails')!.order).toBe(0);
  expect(after.classes.find((c) => c.id === 'ads')!.order).toBe(1);
  onChange.mockClear();
  const first = el('Ad campaigns');
  vi.spyOn(first, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 90, bottom: 190, left: 0, right: 0, width: 0, x: 0, y: 100, toJSON() {} } as DOMRect);
  drag(el('Emails'), first, 105);
  expect(next(onChange).classes.find((c) => c.id === 'emails')!.order).toBe(0);
});

it('+ on a card adds a class that leads to it', () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Add a class that leads to Users' }));
  fireEvent.click(within(screen.getByRole('menu', { name: 'Pick a Data Mart' })).getByRole('menuitem', { name: /Spare/ }));
  const out = next(onChange);
  const added = out.classes.find((c) => c.entityMartId === 'spare')!;
  expect(leadsTo(out, added.id)?.to.classId).toBe('users');
});

it('shows the slot and no tree when there is no critical class', () => {
  setup({ criticalId: null });
  expect(screen.getByText('Star the target metric to set the Company level critical class')).toBeInTheDocument();
  expect(screen.queryAllByRole('treeitem')).toHaveLength(0);
  expect(screen.getByRole('list')).toBeInTheDocument();
  expect(within(screen.getByRole('list')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Revenue', 'Support tickets']);
  expect(document.querySelectorAll('[data-from]')).toHaveLength(0);
});

it('labels the critical class', () => {
  setup();
  expect(within(el('Revenue')).getByText('Company level critical class')).toBeInTheDocument();
  expect(within(el('Users')).queryByText('Company level critical class')).toBeNull();
});

it('marks recommended metrics and counts recommended dimensions', () => {
  setup();
  const users = el('Users');
  expect(within(users).getByTitle('Recommended')).toHaveAttribute('aria-label', 'Recommended');
  expect(within(users).getByText('2 recommended dimensions')).toBeInTheDocument();
  expect(within(el('Partners')).getByText('1 recommended dimension')).toBeInTheDocument();
  expect(within(el('Emails')).queryByText(/recommended/)).toBeNull();
});

it('a member cannot drag or add', () => {
  setup({ readOnly: true });
  expect(document.querySelector('[draggable="true"]')).toBeNull();
  expect(screen.queryAllByRole('button', { name: /^Add a class that leads to/ })).toHaveLength(0);
  expect(screen.queryByRole('button', { name: '+ Add class' })).toBeNull();
  fireEvent.dragStart(el('Users'), { dataTransfer: dataTransfer() });
  expect(el('Users')).not.toHaveAttribute('data-dim');
  expect(screen.getByRole('region', { name: 'Not in the tree yet' })).toBeInTheDocument();
});

it('a member with nothing unplaced sees no free zone', () => {
  const all: FlowSettings = { ...flow, classes: flow.classes.filter((c) => c.id !== 'tickets') };
  setup({ flow: all, readOnly: true });
  expect(screen.queryByRole('region', { name: 'Not in the tree yet' })).toBeNull();
});

it('is a tree for assistive technology', () => {
  const { onSelect } = setup();
  expect(screen.getByRole('tree', { name: 'Value tree' })).toBeInTheDocument();
  expect(el('Visitors')).toHaveAttribute('aria-level', '3');
  expect(el('Revenue')).toHaveAttribute('aria-level', '1');
  expect(el('Visitors')).toHaveAttribute('aria-selected', 'false');
  fireEvent.keyDown(el('Visitors'), { key: ' ' });
  expect(onSelect).toHaveBeenCalledWith('visitors');
});

it('arrows into one class end in one shared arrowhead', () => {
  setup();
  expect(document.querySelectorAll('[data-from]')).toHaveLength(5);
  expect(document.querySelectorAll('[data-stub-to="visitors"]')).toHaveLength(1);
  expect(document.querySelectorAll('[data-stub-to]')).toHaveLength(3);
});
