import { fireEvent, render, screen, within } from '../test-host';
import { useState } from 'react';
import { MultiSelect } from './MultiSelect';

const options = [
  { value: 'channel', label: 'channel', caption: 'Users' },
  { value: 'country', label: 'country', caption: 'Users' },
  { value: 'plan', label: 'plan', caption: 'Orders' },
];

const Host = ({ search = true }: { search?: boolean }) => {
  const [v, setV] = useState<string[]>([]);
  return <MultiSelect label="Dims" value={v} options={options} onChange={setV} placeholder="All dimensions" searchPlaceholder={search ? 'Search' : undefined} />;
};

test('each item shows its caption over the label and is named by both', () => {
  render(<Host />);
  fireEvent.click(screen.getByRole('combobox', { name: 'Dims' }));
  const o = screen.getByRole('option', { name: 'Users · channel' });
  expect(o.querySelector('.gy-combo-group')).toHaveTextContent('Users');
  expect(o.querySelector('.gy-combo-label')).toHaveTextContent('channel');
});

test('typing filters by label and caption, Enter toggles the highlighted result, the list stays open', () => {
  render(<Host />);
  const box = screen.getByRole('combobox', { name: 'Dims' });
  expect(box).toHaveAttribute('placeholder', 'All dimensions');
  fireEvent.click(box);
  expect(box).toHaveAttribute('placeholder', 'Search');
  fireEvent.change(box, { target: { value: 'ord' } });
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Orders' + 'plan']);
  fireEvent.change(box, { target: { value: 'cou' } });
  fireEvent.keyDown(box, { key: 'ArrowDown' });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(screen.getByRole('option', { name: 'Users · country' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('listbox')).toBeInTheDocument();
});

test('Space types in the search and does not toggle; Escape closes only the list', () => {
  render(<Host />);
  const box = screen.getByRole('combobox', { name: 'Dims' });
  fireEvent.click(box);
  fireEvent.keyDown(box, { key: ' ' });
  expect(screen.getAllByRole('option').every((o) => o.getAttribute('aria-selected') === 'false')).toBe(true);
  const esc = fireEvent.keyDown(box, { key: 'Escape' });
  expect(esc).toBe(false);
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('a pick shows as a badge next to the search and the empty result says so', () => {
  render(<Host />);
  const box = screen.getByRole('combobox', { name: 'Dims' });
  fireEvent.click(box);
  fireEvent.click(screen.getByRole('option', { name: 'Orders · plan' }));
  expect(within(box.closest('.gy-multi')!).getByText('plan')).toBeInTheDocument();
  fireEvent.change(box, { target: { value: 'zzz' } });
  expect(screen.getByRole('status')).toHaveTextContent('No matching options');
});

test('without a search placeholder it behaves as before', () => {
  render(<Host search={false} />);
  const box = screen.getByRole('combobox', { name: 'Dims' });
  expect(box.tagName).toBe('DIV');
});
