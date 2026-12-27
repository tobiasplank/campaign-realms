import { expect, it } from 'vitest';
import { canTakeBack } from '../takeBack';

it('offers to take back only what comes back as a whole', () => {
  // The player drank a potion, or a dose of an opened item, or water
  expect(canTakeBack({ booked: true, entryId: 'entry' })).toBe(true);
  expect(canTakeBack({ booked: false, entryId: null })).toBe(true);
  // A DM role used one up for the player: its entry stays
  expect(canTakeBack({ booked: true, entryId: null })).toBe(false);
  // A DM role gave a dose: the player is asked to roll the healing
  expect(canTakeBack({ booked: false, entryId: null, asked: true })).toBe(false);
});
