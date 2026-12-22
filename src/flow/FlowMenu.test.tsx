import { fireEvent, render, screen } from '@testing-library/react';
import { Funnel, Layers, SquareStack } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { FlowMenu, type FlowMenuItem } from './FlowMenu';

function setup(extra: Partial<{ onClose: () => void; pick: () => void; dim: () => void; slice: () => void }> = {}) {
  const onClose = extra.onClose ?? vi.fn();
  const pick = extra.pick ?? vi.fn();
  const dim = extra.dim ?? vi.fn();
  const slice = extra.slice ?? vi.fn();
  const items: FlowMenuItem[] = [
    { kind: 'action', label: 'Collapse', icon: SquareStack, onSelect: pick },
    { kind: 'group', label: 'Include paid', icon: Funnel, items: [
      { kind: 'action', label: 'Filter', icon: Funnel, hint: 'Keeps only the rows that match', onSelect: () => {} },
      { kind: 'action', label: 'Slice', icon: Layers, onSelect: slice },
    ] },
    { kind: 'radio', label: 'Count unique', checked: true, onSelect: () => {} },
    { kind: 'radio', label: 'Average', checked: false, disabled: true, hint: 'No Sum or Count unique', separatorBefore: true, onSelect: dim },
  ];
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  render(<FlowMenu anchor={anchor} label="Node" items={items} onClose={onClose} />);
  return { onClose, pick, dim, slice, anchor };
}

describe('FlowMenu', () => {
  it('Show all opens in place and keeps the menu open', () => {
    const onClose = vi.fn(); const other = vi.fn();
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    render(<FlowMenu anchor={anchor} label="Metric" onClose={onClose} items={[
      { kind: 'radio', label: 'Users', checked: true, onSelect: () => {} },
      { kind: 'expand', label: 'Show all', items: [
        { kind: 'radio', label: 'Revenue', checked: false, onSelect: other },
        { kind: 'radio', label: 'Rate', checked: false, disabled: true, onSelect: () => {} },
      ] },
    ]} />);
    const show = screen.getByRole('menuitem', { name: 'Show all' });
    expect(show).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(show);
    expect(screen.getByRole('menu', { name: 'Metric' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('menuitem', { name: 'Show all' })).toBeNull();
    expect(screen.getByRole('menuitemradio', { name: 'Revenue' })).toHaveFocus();
    expect(screen.getByRole('menuitemradio', { name: 'Rate' })).toBeInTheDocument();
    expect(screen.getByRole('separator')).toBeInTheDocument();
    // arrow keys run over the whole list, up from the first of the new items to Users
    fireEvent.keyDown(screen.getByRole('menuitemradio', { name: 'Revenue' }), { key: 'ArrowUp' });
    expect(screen.getByRole('menuitemradio', { name: 'Users' })).toHaveFocus();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Revenue' }));
    expect(other).toHaveBeenCalled();
  });

  it('Show all opens on Enter too', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    render(<FlowMenu anchor={anchor} label="Metric" onClose={vi.fn()} items={[
      { kind: 'expand', label: 'Show all', items: [{ kind: 'radio', label: 'Revenue', checked: false, onSelect: () => {} }] },
    ]} />);
    const show = screen.getByRole('menuitem', { name: 'Show all' });
    show.focus();
    // a keyboard Enter or Space on a button arrives as a click with no pointer
    fireEvent.click(show, { detail: 0 });
    expect(screen.getByRole('menuitemradio', { name: 'Revenue' })).toHaveFocus();
  });

  it('a disabled action does nothing and keeps the menu open', () => {
    const onSelect = vi.fn(); const onClose = vi.fn();
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    render(<FlowMenu anchor={anchor} label="Add a class" onClose={onClose} items={[{ kind: 'action', label: 'Visitors', icon: Funnel, disabled: true, hint: 'Visitors has no metric a funnel can add up', onSelect }]} />);
    const item = screen.getByRole('menuitem', { name: /Visitors/ });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAttribute('data-dim', 'true');
    expect(item).toHaveAccessibleDescription('Visitors has no metric a funnel can add up');
    fireEvent.click(item);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Add a class' })).toBeInTheDocument();
  });

  it('an indented action is indented', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    render(<FlowMenu anchor={anchor} label="Add a class" onClose={vi.fn()} items={[
      { kind: 'action', label: 'Users', icon: Funnel, onSelect: () => {} },
      { kind: 'action', label: 'Visitors', icon: Funnel, indent: 2, onSelect: () => {} },
    ]} />);
    expect(screen.getByRole('menuitem', { name: 'Users' }).style.paddingLeft).toBe('');
    expect(screen.getByRole('menuitem', { name: 'Visitors' }).style.paddingLeft).toBe('calc(0.5rem + 2 * 1rem)');
  });

  it('opens on the first item with the right roles', () => {
    setup();
    expect(screen.getByRole('menu', { name: 'Node' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Collapse' })).toHaveFocus();
    expect(screen.getByRole('menuitem', { name: /Include paid/ })).toHaveAttribute('aria-haspopup', 'menu');
    expect(screen.getByRole('menuitemradio', { name: 'Count unique' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitemradio', { name: /Average/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('No Sum or Count unique');
  });

  it('moves focus into a group opened by keyboard Enter, not by a mouse click', () => {
    setup();
    const group = screen.getByRole('menuitem', { name: /Include paid/ });
    fireEvent.click(group, { detail: 1 });
    expect(group).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: 'Filter' })).not.toHaveFocus();
    fireEvent.click(group, { detail: 0 });
    expect(screen.getByRole('menuitem', { name: 'Filter' })).toHaveFocus();
  });

  it('describes an item by its hint for screen readers', () => {
    setup();
    fireEvent.click(screen.getByRole('menuitem', { name: /Include paid/ }));
    expect(screen.getByRole('menuitem', { name: 'Filter' })).toHaveAccessibleDescription('Keeps only the rows that match');
    expect(screen.getByRole('menuitemradio', { name: /Average/ })).toHaveAccessibleDescription('No Sum or Count unique');
  });

  it('moves with ArrowDown and ArrowUp', () => {
    setup();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Collapse' }), { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: /Include paid/ })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'Collapse' })).toHaveFocus();
  });

  it('opens a group with ArrowRight and closes it with ArrowLeft', () => {
    const { onClose } = setup();
    const group = screen.getByRole('menuitem', { name: /Include paid/ });
    group.focus();
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(screen.getByRole('menuitem', { name: 'Filter' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(screen.queryByRole('menuitem', { name: 'Filter' })).toBeNull();
    expect(group).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens a group on hover and click, and runs a sub item', () => {
    const { slice, onClose } = setup();
    const group = screen.getByRole('menuitem', { name: /Include paid/ });
    fireEvent.mouseEnter(group);
    expect(screen.getByRole('menuitem', { name: 'Slice' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Slice' }));
    expect(slice).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalled();
  });

  it('Escape closes a submenu first, then the menu, and focus returns to the anchor', () => {
    const { onClose, anchor } = setup();
    const group = screen.getByRole('menuitem', { name: /Include paid/ });
    fireEvent.click(group);
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Filter' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(group, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(anchor).toHaveFocus();
  });

  it('does not select a dimmed radio', () => {
    const { dim, onClose } = setup();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Average/ }));
    expect(dim).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a click outside', () => {
    const { onClose } = setup();
    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
