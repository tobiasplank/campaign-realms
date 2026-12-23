/** Pauses between signature checks (package S5) */
import { expect, it, vi } from 'vitest';
import { freeTurn } from '../turns';

it('lets others have their turn after a long stretch of work, and only then', async () => {
  const now = vi.spyOn(performance, 'now');
  const others = vi.fn();
  now.mockReturnValue(1000);
  setTimeout(others);
  await freeTurn();
  expect(others).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1030);
  setTimeout(others);
  await freeTurn();
  expect(others).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1050);
  await freeTurn();
  expect(others).toHaveBeenCalledTimes(2);
  now.mockRestore();
});
