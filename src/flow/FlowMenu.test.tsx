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
