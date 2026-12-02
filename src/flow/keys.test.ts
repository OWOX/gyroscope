import { describe, expect, it } from 'vitest';
import { BLANK_KEY, OTHER_KEY, TOTAL_KEY, cell, keyOf, labelOf } from './keys';

describe('keys', () => {
  it('reads null and undefined as the blank key, anything else as its text', () => {
    expect(keyOf(null)).toBe(BLANK_KEY);
    expect(keyOf(undefined)).toBe(BLANK_KEY);
    expect(keyOf(true)).toBe('true');
    expect(keyOf(3)).toBe('3');
  });
  it('names the blank, Other and total nodes', () => {
    expect(labelOf(BLANK_KEY)).toBe('(blank)');
    expect(labelOf(OTHER_KEY)).toBe('Other');
    expect(labelOf(TOTAL_KEY, 'Orders')).toBe('Orders');
    expect(labelOf('paid')).toBe('paid');
  });
  it('finds a joined cell under its dotted or underscored key', () => {
    expect(cell({ 'orders.status': 'paid' }, 'orders.status')).toBe('paid');
    expect(cell({ orders_status: 'paid' }, 'orders.status')).toBe('paid');
    expect(cell({ status: null }, 'status')).toBeNull();
  });
});
