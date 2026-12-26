import { describe, expect, it } from 'vitest';
import { recipientsForPlayer } from '../recipientsShown';

const pc = (id: string, owner_id: string) => ({ id, owner_id });
const row = (party_id: string, character_id: string, status = 'active') => ({ party_id, character_id, status });

describe('recipientsForPlayer', () => {
  const characters = [pc('mira', 'u1'), pc('bram', 'u2'), pc('tamsin', 'u3')];

  it('names the own character without a party, and nobody else', () => {
    expect(recipientsForPlayer(characters, [row('watch', 'bram')], 'u1')).toEqual({ characters: [characters[0]], memberships: [] });
  });

  it('adds the characters of the own parties', () => {
    const memberships = [row('watch', 'mira'), row('watch', 'bram'), row('others', 'tamsin')];
    expect(recipientsForPlayer(characters, memberships, 'u1')).toEqual({ characters: [characters[0], characters[1]], memberships: memberships.slice(0, 2) });
  });

  it('counts only active memberships', () => {
    expect(recipientsForPlayer(characters, [row('watch', 'mira', 'invited'), row('watch', 'bram')], 'u1')).toEqual({ characters: [characters[0]], memberships: [] });
  });
});
