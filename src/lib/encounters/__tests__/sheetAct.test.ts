import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { parsePremade, type PremadeRow } from '../../premade/premade';
import { weaponAttacks } from '../../play/attacks';
import { sheetAttackOptions } from '../npcCombat';
import { sheetWeaponName } from '../weaponNames';
import { encodeSheetAct, parseSheetAct, SHEET_ACT_MAX, sheetActTarget } from '../sheetAct';

const premades = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
const sheetOf = (slug: string) => deriveCharacterSheet(parsePremade(premades.find((row) => row.slug === slug)!)!.build, srd);

describe('the sheet in the fight (S2)', () => {
  it('hands weapons and spells over by reference and reads them back', () => {
    for (const act of [{ kind: 'attack' as const, ref: 'srd:item:dagger' }, { kind: 'spell' as const, ref: 'campaign:0193@4' }, { kind: 'attack' as const, ref: 'unarmed' }, { kind: 'feature' as const, ref: 'action:orc.1' }]) {
      expect(parseSheetAct(encodeSheetAct(act))).toEqual(act);
    }
    expect(sheetActTarget('abc')).toBe('fight-act:abc');
  });

  it('rejects anything else', () => {
    for (const value of [null, '', 'attack', 'attack:', 'cast:srd:spell:light', 'spell:two words', `spell:${'x'.repeat(SHEET_ACT_MAX + 1)}`]) {
      expect(parseSheetAct(value)).toBeNull();
    }
  });

  it('names a sheet weapon exactly as its attack option in the fight', () => {
    const sheet = sheetOf('halfling-rogue');
    const options = sheetAttackOptions(sheet, srd, 'de', 'Waffenloser Schlag');
    for (const attack of weaponAttacks(sheet, srd).filter((item) => !item.unusable)) {
      expect(options.map((item) => item.name)).toContain(sheetWeaponName(attack.ref, srd, 'de', 'Waffenloser Schlag'));
    }
  });
});
