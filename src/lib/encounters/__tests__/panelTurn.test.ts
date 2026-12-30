import { describe, expect, it } from 'vitest';
import { panelAfterTurn } from '../panelTurn';

describe('the action panel when the turn changes', () => {
  it('ends the Attack action with the own turn, even while its second target is chosen', () => {
    expect(panelAfterTurn({ before: 'bram', now: 'wolf', actor: 'bram', mine: false, aiming: true, reaction: false })).toEqual({ ended: true, actor: 'bram', stays: false });
  });

  it('ends it as well when the same combatant is up again', () => {
    expect(panelAfterTurn({ before: 'bram', now: 'bram', actor: 'bram', mine: true, aiming: true, reaction: false })).toEqual({ ended: true, actor: 'bram', stays: false });
  });

  it('leaves who prepares outside the own turn alone', () => {
    expect(panelAfterTurn({ before: 'wolf', now: 'tamsin', actor: 'bram', mine: false, aiming: true, reaction: false })).toEqual({ ended: false, actor: 'bram', stays: true });
    // Also when the own turn begins meanwhile
    expect(panelAfterTurn({ before: 'tamsin', now: 'bram', actor: 'bram', mine: true, aiming: true, reaction: false })).toEqual({ ended: false, actor: 'bram', stays: true });
  });

  it('ends an open Reaction with every change of the turn', () => {
    expect(panelAfterTurn({ before: 'wolf', now: 'tamsin', actor: 'bram', mine: false, aiming: true, reaction: true })).toEqual({ ended: false, actor: 'bram', stays: false });
    // On the own turn it would be taken for the action
    expect(panelAfterTurn({ before: 'wolf', now: 'bram', actor: 'bram', mine: true, aiming: true, reaction: true })).toEqual({ ended: false, actor: 'bram', stays: false });
  });

  it('follows the turn to another combatant of the reader', () => {
    expect(panelAfterTurn({ before: 'wolf', now: 'goblin', actor: 'wolf', mine: true, aiming: true, reaction: false })).toEqual({ ended: true, actor: 'goblin', stays: false });
    expect(panelAfterTurn({ before: 'bram', now: 'goblin', actor: 'wolf', mine: true, aiming: true, reaction: false })).toEqual({ ended: false, actor: 'goblin', stays: false });
  });

  it('shows the choice when the panel opens', () => {
    expect(panelAfterTurn({ before: null, now: 'bram', actor: 'bram', mine: true, aiming: false, reaction: false })).toEqual({ ended: false, actor: 'bram', stays: false });
  });
});
