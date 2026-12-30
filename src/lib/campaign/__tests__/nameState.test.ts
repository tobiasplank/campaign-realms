import { expect, it } from 'vitest';
import { mayAccept, nameStateOf } from '../nameState';

const owner = (name: string) => ({ id: 'u', name, signingKeys: null });
const records = [{ id: 'a', owner: owner('Mira') }, { id: 'b', owner: owner('Tam') }, { id: 'c', owner: owner('') }];
const names = new Map([['a', 'Lark']]);

it('knows a character by its name, else by its player', () => {
  const states = ['a', 'b', 'c', 'd'].map((id) => nameStateOf(id, names, records));
  expect(states).toEqual(['named', { player: 'Tam' }, 'nobody', 'unread']);
  expect(states.map(mayAccept)).toEqual([true, true, false, false]);
});

it('decides nothing while all names or the whole list are missing', () => {
  expect(nameStateOf('b', null, records)).toBe('unread');
  expect(nameStateOf('b', names, [])).toBe('unread');
});
