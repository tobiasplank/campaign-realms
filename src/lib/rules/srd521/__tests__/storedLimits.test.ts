import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { LIMITS, parseCharacterSheet, SECTION_VERSION } from '../parse.ts';
import { makeBuild, srd } from './fixtures.ts';

describe('stored builds stay readable at every level', () => {
  const classes = srd.list('class');

  it('fits every choice of every SRD class at level 20 into the parser limits', () => {
    expect(classes.length).toBeGreaterThan(0);
    for (const cls of classes) {
      const base = makeBuild({ level: 20, class: cls.ref });
      const subclass = resolveBuild(base, srd).slots.find((slot) => slot.kind === 'subclass')?.options?.[0];
      const build = subclass ? makeBuild({ level: 20, class: cls.ref, choices: { 'class.subclass': [subclass] } }) : base;
      const slots = resolveBuild(build, srd).slots;
      expect(slots.length, cls.ref).toBeLessThanOrEqual(LIMITS.choices);
      for (const slot of slots) expect(slot.count, `${cls.ref} ${slot.id}`).toBeLessThanOrEqual(LIMITS.picksPerChoice);
    }
  });

  it('reads back a level 20 Wizard with a full spellbook', () => {
    const wizard = makeBuild({ level: 20, class: 'srd:class:wizard' });
    const slot = resolveBuild(wizard, srd).slots.find((entry) => entry.id === 'class.spellbook');
    expect(slot?.count).toBe(44);
    const build = { ...wizard, choices: { 'class.spellbook': (slot?.options ?? []).slice(0, 44) } };
    const section = { version: SECTION_VERSION, build, notes: '' };
    expect(parseCharacterSheet(JSON.parse(JSON.stringify(section)))).not.toBeNull();
  });

  it('leaves room for the largest homebrew spellbook', () => {
    expect(20 + 10 * 19).toBeLessThanOrEqual(LIMITS.picksPerChoice);
  });
});
