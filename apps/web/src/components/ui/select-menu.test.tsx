import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { SelectMenu } from './select-menu';

const OPTIONS = [
  { value: 'order', label: 'Display order' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'newest', label: 'Newest first' },
];
function setup() {
  const [changed, escaped] = [vi.fn(), vi.fn()];
  function Example() {
    const [value, setValue] = useState('order');
    return (
      <div onKeyDown={(event) => event.key === 'Escape' && escaped()}>
        <SelectMenu
          label="Sort by"
          value={value}
          options={OPTIONS}
          onChange={(next) => {
            changed(next);
            setValue(next);
          }}
        />
        <p>Outside</p>
      </div>
    );
  }
  render(<Example />);
  return { user: userEvent.setup(), changed, escaped, box: screen.getByRole('combobox') };
}

it('works with the keyboard and keeps the focus on the button', async () => {
  const { user, changed, escaped, box } = setup();
  await user.tab();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('option', { name: 'Display order' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await user.keyboard('{End}');
  expect(box).toHaveAttribute(
    'aria-activedescendant',
    screen.getByRole('option', { name: 'Newest first' }).id,
  );
  await user.keyboard('{ArrowUp}{Enter}');
  expect(changed.mock.calls).toEqual([['name']]);
  expect(box).toHaveTextContent('Name (A–Z)');
  expect(box).toHaveFocus();

  await user.keyboard(' ne');
  await user.keyboard('{Enter}');
  expect(changed).toHaveBeenLastCalledWith('newest');

  // Escape closes the list only, not what is around it.
  await user.keyboard('{Enter}{Escape}');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(escaped).not.toHaveBeenCalled();
  await user.keyboard('{Escape}');
  expect(escaped).toHaveBeenCalledOnce();
});

it('chooses with the pointer and closes on a press outside', async () => {
  const { user, changed, box } = setup();
  await user.click(box);
  await user.click(screen.getByRole('option', { name: 'Newest first' }));
  expect(changed.mock.calls).toEqual([['newest']]);
  await user.click(box);
  await user.click(screen.getByText('Outside'));
  expect(screen.queryByRole('listbox')).toBeNull();
  await user.click(box);
  await user.click(box);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(changed).toHaveBeenCalledOnce();
});
