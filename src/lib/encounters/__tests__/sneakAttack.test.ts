import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sneakOf } from '../../play/sneakAttack';
import { parsePremade, type PremadeRow } from '../../premade/premade';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { damageRoll, rollAttack } from '../actions';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { sheetAttackOptions } from '../npcCombat';
import { sneakSpent, sneakStanding, sneakWeapon, withSneak } from '../sneakAttack';
import { deriveState } from '../state';

const premades = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
const sheetOf = (slug: string) => deriveCharacterSheet(parsePremade(premades.find((row) => row.slug === slug)!)!.build, srd);
const DM = 'dm-user';
const PLAYER = 'player-user';
const ROGUE = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[ROGUE, PLAYER]]) };
const sneak = { name: 'Sneak Attack', dice: '3d6' };
const template = '{weapon} ({feature})';

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-29T10:00:00Z', event });
const opening = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'rogue', name: 'Rogue', side: 'players', kind: 'pc', characterId: ROGUE }, { pid: 'b1', name: 'Bandit', side: 'enemies', kind: 'monster' }] }),
    ev({ t: 'stats', entries: [{ pid: 'b1', ac: 12, hpMax: 30, initMod: 1, attacks: [] }] }, DM, 'gm'),
    ev({ t: 'turn', pid: 'rogue', round: 1 }),
  ];
};
const stab = withSneak({ name: 'Dagger', toHit: 5, damage: '1d4+3' }, sneak, template);
const actor = (list: EncounterEvent[]) => deriveState(list, authority).combatants.find((item) => item.pid === 'rogue')!;

describe('Sneak Attack (SRD 5.2.1)', () => {
  it('has the dice of the Rogue level, and only Rogues have it', () => {
    expect(sneakOf(sheetOf('halfling-rogue'), srd)).toMatchObject({ name: { en: 'Sneak Attack' }, dice: expect.stringMatching(/^\d+d6$/) });
    expect(sneakOf(sheetOf('human-fighter'), srd)).toBeNull();
  });

  it('takes Finesse and Ranged weapons, also in the second hand, never fists', () => {
    const sheet = sheetOf('halfling-rogue');
    const options = sheetAttackOptions(sheet, srd, 'en', 'Unarmed Strike', '{weapon}, second weapon').map((option) => option.name);
    const fits = options.filter((name) => sneakWeapon(name, sheet, srd, 'en', '{weapon}, second weapon'));
    expect(fits.length).toBeGreaterThan(0);
    expect(fits).not.toContain('Unarmed Strike');
    for (const name of fits) {
      const weapon = srd.list('item').find((item) => item.name.en === name.replace(', second weapon', ''))?.data.weapon;
      expect(weapon?.range === 'ranged' || weapon?.properties.includes('finesse'), name).toBe(true);
    }
  });

  it('counts with Advantage, asks for the ally otherwise and never counts with Disadvantage or against several', () => {
    const list = opening();
    const state = deriveState(list, authority);
    const standing = (targets: string[], mode: 'normal' | 'advantage' | 'disadvantage') => sneakStanding(state, actor(list), targets, mode, sneak);
    expect(standing(['b1'], 'advantage')).toBe('advantage');
    expect(standing(['b1'], 'normal')).toBe('ask');
    expect(standing(['b1'], 'disadvantage')).toBe('disadvantage');
    expect(standing(['b1', 'b2'], 'advantage')).toBe('targets');
  });

  it('joins the damage roll, doubled on a Critical Hit, and passes the events readers check', () => {
    expect(stab).toMatchObject({ name: 'Dagger (Sneak Attack)', damage: '1d4+3+3d6' });
    const event = rollAttack('rogue', 'b1', stab, 'normal', {}, (sides) => sides, true);
    expect(parsePublicEvent(event)).toEqual(event);
    const damage = damageRoll({ seq: 5, target: 'b1', later: stab.damage!, critical: true }, () => 1);
    expect(damage).toMatchObject({ damage: { dice: Array(8).fill(1), mod: 3 } });
  });

  it('is spent by a hit until the next turn begins; a miss or an attack taken back spends nothing', () => {
    const swing = (list: EncounterEvent[], outcome?: 'hit' | 'miss' | 'void') => {
      list.push(ev(rollAttack('rogue', 'b1', stab, 'normal', {}, () => 10, true), PLAYER));
      const attack = seq;
      if (outcome) list.push(ev({ t: 'resolve', attack, target: 'b1', outcome, amount: 0 }));
      return deriveState(list, authority);
    };
    expect(sneakSpent(swing(opening()), 'rogue', sneak)).toBe(true);
    expect(sneakSpent(swing(opening(), 'hit'), 'rogue', sneak)).toBe(true);
    expect(sneakSpent(swing(opening(), 'miss'), 'rogue', sneak)).toBe(false);
    expect(sneakSpent(swing(opening(), 'void'), 'rogue', sneak)).toBe(false);
    const list = opening();
    swing(list, 'hit');
    list.push(ev({ t: 'turn', pid: 'b1', round: 1 }));
    // Once per turn, so the Reaction in somebody else's turn may use it again
    expect(sneakSpent(deriveState(list, authority), 'rogue', sneak)).toBe(false);
  });

  it('stays in the name of an attack with a very long weapon name', () => {
    const long = withSneak({ name: 'Dagger of the '.padEnd(80, 'x'), toHit: 5, damage: '1d4+3' }, sneak, template);
    expect(long.name.length).toBeLessThanOrEqual(80);
    expect(long.name).toContain(sneak.name);
  });
});
