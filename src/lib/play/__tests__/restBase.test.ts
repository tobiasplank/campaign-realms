import { describe, expect, it } from 'vitest';
import { makeBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';
import { resolveBuild } from '../../rules/srd521/choices';
import { withRestChoices } from '../../rules/srd521/restChoices';
import { rebasePlayState } from '../rebase';
import { settleRestChoices } from '../restBase';
import { emptyPlayState, openRestWindow, parsePlayState, resetRestChoices, setRestChoice, type CharacterPlayState } from '../state';

const id = 'class.spells';
const names = (...slugs: string[]) => slugs.map((slug) => ref('spell', slug));
const four = names('bless', 'cure-wounds', 'command', 'sanctuary');
const table = names('bless', 'cure-wounds', 'command', 'guiding-bolt');
const edited = names('bless', 'cure-wounds', 'healing-word', 'sanctuary');
const sheet = (picks: string[]) => makeBuild({ level: 1, class: ref('class', 'cleric'), abilities: { method: 'standard-array', base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } }, choices: { [id]: picks } });
const chosen = (picks = table, base = { picks: four, sheet: 5 }) => setRestChoice(emptyPlayState(), id, picks, base);
const read = (state: unknown) => parsePlayState(JSON.parse(JSON.stringify(state)));
/** As a page from before stored it */
const older: CharacterPlayState = { ...emptyPlayState(), restChoices: { [id]: table } };

describe('settleRestChoices', () => {
  it('notes what the sheet says for a choice from before that was noted, once', () => {
    const noted = settleRestChoices(older, sheet(four), srd, 5);
    expect(noted).toEqual(chosen());
    expect(settleRestChoices(noted, sheet(four), srd, 5)).toBe(noted);
    expect(settleRestChoices(emptyPlayState(), sheet(four), srd, 5)).toEqual(emptyPlayState());
  });

  it('takes over a later edit, and shows the same before and after', () => {
    const settled = settleRestChoices(chosen(), sheet(edited), srd, 6);
    const picks = names('bless', 'cure-wounds', 'guiding-bolt', 'healing-word');
    expect(settled.restChoices?.[id]).toEqual(picks);
    expect(settled.restBase?.[id]).toEqual({ picks: edited, sheet: 6 });
    const show = (state: CharacterPlayState) => withRestChoices(sheet(edited), state.restChoices, srd, state.restBase, 6).choices[id];
    expect(show(settled)).toEqual(show(chosen()));
    expect(settleRestChoices(settled, sheet(edited), srd, 6)).toBe(settled);
    // A new number alone changes nothing
    expect(settleRestChoices(settled, sheet(edited), srd, 7)).toBe(settled);
  });

  it('drops the choice when the sheet says the same now', () => {
    expect(settleRestChoices(chosen(), sheet(table), srd, 6)).toEqual(emptyPlayState());
  });

  it('counts an edit that takes back an earlier one', () => {
    const there = settleRestChoices(chosen(), sheet(edited), srd, 6);
    expect(settleRestChoices(there, sheet(four), srd, 7).restChoices?.[id]).toEqual(names('bless', 'cure-wounds', 'guiding-bolt', 'command'));
  });

  it('changes nothing on a page that still has an older sheet', () => {
    const settled = settleRestChoices(chosen(), sheet(edited), srd, 6);
    expect(settleRestChoices(settled, sheet(four), srd, 5)).toBe(settled);
  });

  it('takes over what a level up brought next to spells that are always prepared from then on', () => {
    const life = (picks: string[]) => ({ ...sheet(picks), level: 3, choices: { 'class.subclass': [ref('subclass', 'life-domain')], [id]: picks } });
    const leveled = [...four, ...names('healing-word', 'detect-evil-and-good')];
    const before = names('bane', 'cure-wounds', 'command', 'sanctuary');
    const shown = names('bane', 'command', 'sanctuary', 'healing-word', 'detect-evil-and-good');
    const show = (state: CharacterPlayState, revision = 6) => resolveBuild(withRestChoices(life(leveled), state.restChoices, srd, state.restBase, revision), srd).picks.get(id);
    for (const state of [{ ...older, restChoices: { [id]: before } }, chosen(before)]) {
      expect(show(state)).toEqual(shown);
      const settled = settleRestChoices(state, life(leveled), srd, 6);
      // Cure Wounds stays noted for a sheet without the domain
      expect(settled.restChoices?.[id]).toEqual(names('cure-wounds', ...['bane', 'command', 'sanctuary', 'healing-word', 'detect-evil-and-good']));
      expect(settled.restBase?.[id]).toEqual({ picks: leveled, sheet: 6 });
      expect(show(settled)).toEqual(shown);
      expect(settleRestChoices(settled, life(leveled), srd, 6)).toBe(settled);
    }
  });

  it('keeps a choice whose content is away', () => {
    const own = [...table.slice(0, 3), 'campaign:0190a000-0000-7000-8000-000000000001@1'];
    expect(settleRestChoices(chosen(own), sheet(edited), srd, 6).restChoices?.[id]).toEqual(own);
    expect(settleRestChoices({ ...older, restChoices: { [id]: own } }, sheet(four), srd, 6)).toEqual(chosen(own, { picks: four, sheet: 6 }));
  });
});

describe('what the sheet said, in the play state', () => {
  it('is stored with the choice and goes with it', () => {
    expect(read(chosen())).toEqual(chosen());
    expect(setRestChoice(chosen(), id, null, { picks: four })).toEqual(emptyPlayState());
    const rested = openRestWindow(chosen(), 'long');
    expect(read(rested)?.restWindow).toEqual({ rest: 'long', before: { [id]: table }, base: { [id]: { picks: four, sheet: 5 } } });
    expect(resetRestChoices(setRestChoice(rested, id, four.slice(0, 2), { picks: four, sheet: 5 }), [[id, table, { picks: four, sheet: 5 }]])).toEqual(rested);
  });

  it('is parsed strictly', () => {
    const withBase = (restBase: unknown) => read({ ...older, restBase });
    expect(withBase({ [id]: { picks: [], sheet: 5 } })?.restBase).toEqual({ [id]: { picks: [], sheet: 5 } });
    expect(withBase({ [id]: { picks: four } })?.restBase).toEqual({ [id]: { picks: four } });
    for (const bad of [null, [], { [id]: four }, { [id]: { picks: 'bless' } }, { [id]: { picks: four, sheet: 0.5 } }, { [id]: { picks: four, sheet: -1 } }, { [id]: { picks: four, since: 1 } }, { 'Not A Slot': { picks: four } }]) expect(withBase(bad), JSON.stringify(bad)).toBeNull();
    expect(withBase({ 'class.cantrips': { picks: four } })).not.toHaveProperty('restBase');
  });

  it('never stands between two devices: the choice decides, and the note of one side is enough', () => {
    const noted = settleRestChoices(older, sheet(four), srd, 5);
    const spent = { ...older, damage: 3 };
    // One page notes what the sheet says while the other takes damage, and the other way round
    expect(rebasePlayState(older, spent, noted)).toEqual({ ...noted, damage: 3 });
    expect(rebasePlayState(older, noted, spent)).toEqual({ ...noted, damage: 3 });
    // Both noted it, with different sheets: the stored one stays, whatever comes after it is settled again
    const newer = settleRestChoices(older, sheet(edited), srd, 6);
    expect(rebasePlayState(older, { ...newer, damage: 3 }, newer)).toEqual({ ...newer, damage: 3 });
    // A choice made on this device goes on with its own note
    const other = setRestChoice(older, id, four.slice(0, 3), { picks: four, sheet: 5 });
    expect(rebasePlayState(older, other, noted)).toEqual(other);
  });
});
