import { fireEvent, render, screen } from '../test-host';
import { vi } from 'vitest';
import { Select } from './Select';

const options = [
  { value: 'a', label: 'Spend', group: 'Ads' },
  { value: 'b', label: 'Clicks', group: 'Ads' },
  { value: 'c', label: 'Revenue', group: 'Orders' },
  { value: 'd', label: 'Plain' },
];

const open = (onChange = vi.fn(), value = 'c') => {
  render(<Select label="Field" value={value} options={options} onChange={onChange} searchPlaceholder="Search fields" />);
  const box = screen.getByRole('combobox', { name: 'Field' });
  fireEvent.click(box);
  return { box, onChange };
};

test('the closed control shows group, a dot and the label', () => {
  render(<Select label="Field" value="c" options={options} onChange={vi.fn()} searchPlaceholder="Search fields" />);
  expect(screen.getByRole('combobox', { name: 'Field' })).toHaveValue('Orders · Revenue');
});

test('an option with a group draws it over the label and is named by both', () => {
  open();
  const o = screen.getByRole('option', { name: 'Ads · Spend' });
  expect(o.querySelector('.gy-combo-group')).toHaveTextContent('Ads');
  expect(o.querySelector('.gy-combo-label')).toHaveTextContent('Spend');
  expect(screen.getByRole('option', { name: 'Plain' }).querySelector('.gy-combo-group')).toBeNull();
});

test('search matches the group as well as the label', () => {
  const { box, onChange } = open();
  fireEvent.change(box, { target: { value: 'ads' } });
  expect(screen.getAllByRole('option').map((o) => o.getAttribute('data-value'))).toEqual(['a', 'b']);
  fireEvent.change(box, { target: { value: 'click' } });
  expect(screen.getAllByRole('option').map((o) => o.getAttribute('data-value'))).toEqual(['b']);
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(onChange).toHaveBeenCalledWith('b');
});

test('a value that is not in the list stays visible', () => {
  render(<Select label="Field" value="gone" options={options} onChange={vi.fn()} searchPlaceholder="Search" />);
  expect(screen.getByRole('combobox', { name: 'Field' })).toHaveValue('gone');
});

test('an option with a hint draws it under the label, is named by it, and stays disabled', () => {
  const onChange = vi.fn();
  render(<Select label="Field" value="a" options={[{ value: 'a', label: 'Spend', group: 'Ads' }, { value: 'b', label: 'Clicks', group: 'Ads', disabled: true, hint: 'Checked as a metric' }]} onChange={onChange} searchPlaceholder="Search fields" />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Field' }));
  const o = screen.getByRole('option', { name: 'Ads · Clicks, Checked as a metric' });
  expect(o).toHaveTextContent('Checked as a metric');
  fireEvent.click(o);
  expect(onChange).not.toHaveBeenCalled();
});
