import { describe, expect, it } from 'vitest';
import { acceptedCompanions, acceptedProfile, acceptedStory, applyAccepted, applyChange, changesBuild, parseDmProposal, parsePlayerAnswers, patchProfile, PROPOSAL_VERSION, type DmProposal } from '../proposals.ts';
import { fighterBuild, ref } from './fixtures.ts';

const proposal: DmProposal = {
  version: PROPOSAL_VERSION,
  message: 'Welcome',
  items: [
    { id: 'a1', key: 'content.former|class', label: 'Class missing', change: { kind: 'field', field: 'background', to: ref('background', 'sage') }, comment: '' },
    { id: 'b2', label: 'Feat', change: { kind: 'pick', slotId: 'species.trait.versatile.feat', from: ref('feat', 'alert'), to: ref('feat', 'skilled') }, comment: 'fits better' },
    { id: 'c3', label: 'Level', change: { kind: 'level', to: 1 }, comment: '' },
    { id: 'd4', label: 'Note', change: { kind: 'note' }, comment: 'pick a language' },
  ],
};

describe('proposals', () => {
  it('parses what it wrote and rejects tampered input', () => {
    expect(parseDmProposal(JSON.parse(JSON.stringify(proposal)))).toEqual(proposal);
    expect(parseDmProposal({ ...proposal, items: [{ ...proposal.items[0], change: { kind: 'field', field: 'level', to: 'x' } }] })).toBeNull();
    expect(parseDmProposal({ ...proposal, items: [proposal.items[0], proposal.items[0]] })).toBeNull();
    expect(parseDmProposal({ ...proposal, extra: 1 })).toBeNull();
    expect(parsePlayerAnswers({ version: 1, answers: [{ id: 'a1', accepted: true, comment: '' }] })).not.toBeNull();
    expect(parsePlayerAnswers({ version: 1, answers: [{ id: 'a1', accepted: 'yes', comment: '' }] })).toBeNull();
  });

  it('applies only accepted items', () => {
    const build = fighterBuild();
    const next = applyAccepted(build, proposal, new Set(['b2', 'd4']));
    expect(next.background).toBe(build.background);
    expect(next.choices['species.trait.versatile.feat']).toEqual([ref('feat', 'skilled')]);
    expect(applyChange(build, { kind: 'level', to: 3 }).level).toBe(3);
    expect(applyChange(build, { kind: 'pick', slotId: 'new.slot', from: null, to: 'x' }).choices['new.slot']).toEqual(['x']);
  });

  it('removes picks from a choice with too many', () => {
    const build = { ...fighterBuild(), choices: { ...fighterBuild().choices, 'class.skills': ['athletics', 'history', 'perception'] } };
    const change = { kind: 'remove' as const, slotId: 'class.skills', picks: ['history'] };
    expect(parseDmProposal({ ...proposal, items: [{ id: 'e5', label: 'Skills', change, comment: '' }] })?.items[0].change).toEqual(change);
    expect(parseDmProposal({ ...proposal, items: [{ id: 'e5', label: 'Skills', change: { ...change, picks: [] }, comment: '' }] })).toBeNull();
    expect(parseDmProposal({ ...proposal, items: [{ id: 'e5', label: 'Skills', change: { ...change, picks: ['history', 'history'] }, comment: '' }] })).toBeNull();
    expect(applyChange(build, change).choices['class.skills']).toEqual(['athletics', 'perception']);
  });
});

describe('companion proposals', () => {
  const companion: DmProposal = {
    version: PROPOSAL_VERSION,
    message: '',
    items: [
      { id: 'horse1', label: 'Companion', change: { kind: 'companion', creature: 'srd:monster:riding-horse', name: 'Storm' }, comment: '' },
      { id: 'note1', label: 'Note', change: { kind: 'note' }, comment: '' },
    ],
  };

  it('parses companion items strictly and leaves the build alone', () => {
    expect(parseDmProposal(JSON.parse(JSON.stringify(companion)))).toEqual(companion);
    const bad = { ...companion, items: [{ ...companion.items[0], change: { kind: 'companion', creature: 'srd:item:rope', name: 'Rope' } }] };
    expect(parseDmProposal(bad)).toBeNull();
    expect(parseDmProposal({ ...companion, items: [{ ...companion.items[0], change: { kind: 'companion', creature: 'srd:monster:mastiff', name: '' } }] })).toBeNull();
    const build = fighterBuild();
    expect(applyAccepted(build, companion, new Set(['horse1']))).toEqual(build);
    expect(changesBuild(companion.items[0].change)).toBe(false);
  });

  it('adds accepted companions once, with the item id', () => {
    const added = acceptedCompanions([], companion, new Set(['horse1', 'note1']));
    expect(added).toEqual([{ id: 'horse1', creature: 'srd:monster:riding-horse', name: 'Storm' }]);
    expect(acceptedCompanions(added, companion, new Set(['horse1']))).toEqual(added);
    expect(acceptedCompanions([], companion, new Set())).toEqual([]);
  });
});

describe('whole sheet changes (assistant)', () => {
  const parsed = (change: unknown) => parseDmProposal({ version: PROPOSAL_VERSION, message: '', items: [{ id: 'x1', label: 'X', change, comment: '' }] })?.items[0].change ?? null;
  const base = { str: 17, dex: 14, con: 13, int: 10, wis: 12, cha: 8 };

  it('parses the new kinds strictly', () => {
    for (const change of [
      { kind: 'field', field: 'species', to: ref('species', 'elf'), reset: true },
      { kind: 'choice', slotId: 'class.skills', picks: ['athletics', 'perception'] },
      { kind: 'choice', slotId: 'class.skills', picks: [] },
      { kind: 'abilities', base },
      { kind: 'background-bonus', bonus: { str: 2, con: 1 } },
      { kind: 'story', field: 'ideals', text: 'Keep the lantern lit.' },
    ]) expect(parsed(change)).toEqual(change);
    for (const change of [
      { kind: 'field', field: 'species', to: ref('species', 'elf'), reset: false },
      { kind: 'choice', slotId: 'class.skills', picks: 'athletics' },
      { kind: 'abilities', base: { ...base, str: 31 } },
      { kind: 'abilities', base: { str: 17 } },
      { kind: 'abilities', base: { ...base, luck: 3 } },
      { kind: 'background-bonus', bonus: { str: 3 } },
      { kind: 'story', field: 'notes', text: '' },
      { kind: 'story', field: 'ideals', text: 'x', extra: 1 },
    ]) expect(parsed(change)).toBeNull();
  });

  it('replaces a species with its picks and keeps them without reset', () => {
    const build = { ...fighterBuild(), backgroundBonus: { str: 2, con: 1 } };
    const reset = applyChange(build, { kind: 'field', field: 'species', to: ref('species', 'elf'), reset: true });
    expect(Object.keys(reset.choices).some((id) => id.startsWith('species.'))).toBe(false);
    expect(reset.choices['class.skills']).toEqual(build.choices['class.skills']);
    expect(reset.backgroundBonus).toEqual(build.backgroundBonus);
    expect(applyChange(build, { kind: 'field', field: 'species', to: ref('species', 'elf') }).choices).toEqual(build.choices);
    expect(applyChange(build, { kind: 'field', field: 'background', to: ref('background', 'sage'), reset: true }).backgroundBonus).toEqual({});
  });

  it('sets a whole choice, final scores and the background increases', () => {
    const build = fighterBuild();
    expect(applyChange(build, { kind: 'choice', slotId: 'class.skills', picks: ['history'] }).choices['class.skills']).toEqual(['history']);
    expect(applyChange(build, { kind: 'choice', slotId: 'class.skills', picks: [] }).choices).not.toHaveProperty('class.skills');
    const scored = applyChange(build, { kind: 'abilities', base });
    expect(scored.abilities).toEqual({ method: 'manual', base, final: true });
    expect(scored.backgroundBonus).toEqual({});
    expect(applyChange(build, { kind: 'background-bonus', bonus: { dex: 2, con: 1 } }).backgroundBonus).toEqual({ dex: 2, con: 1 });
  });

  it('collects accepted story texts without touching the build', () => {
    const story = { kind: 'story' as const, field: 'ideals' as const, text: 'New' };
    const items = [
      { id: 's1', label: 'Story', change: story, comment: '' },
      { id: 's2', label: 'Story', change: { ...story, field: 'flaws' as const }, comment: '' },
    ];
    const build = fighterBuild();
    expect(applyChange(build, story)).toBe(build);
    expect(changesBuild(story)).toBe(false);
    expect(acceptedStory({ version: PROPOSAL_VERSION, message: '', items }, new Set(['s1']))).toEqual({ ideals: 'New' });
  });
});

describe('alignment, facts and proficiencies (plan 20261222_plan_assistant_gaps.md, step 2)', () => {
  const sword = ref('item', 'longsword');
  const parsed = (change: unknown) => parseDmProposal({ ...proposal, items: [{ id: 'x1', label: '', change, comment: '' }] })?.items[0].change ?? null;

  it('parses strictly', () => {
    for (const change of [
      { kind: 'alignment', to: 'lawful-good' },
      { kind: 'profile', profile: { age: '120', faith: '', lifestyle: 'modest' } },
      { kind: 'profile', profile: { lifestyle: '' } },
      { kind: 'training', training: { weapons: [sword], tools: [] } },
    ]) expect(parsed(change)).toEqual(change);
    for (const change of [
      { kind: 'alignment', to: 'none' },
      { kind: 'alignment', to: 'lawful-good', from: 'neutral' },
      { kind: 'profile', profile: {} },
      { kind: 'profile', profile: { age: 120 } },
      { kind: 'profile', profile: { shoe: '43' } },
      { kind: 'profile', profile: { age: 'x'.repeat(5000) } },
      { kind: 'profile', profile: { lifestyle: 'royal' } },
      { kind: 'training', training: {} },
      { kind: 'training', training: { skills: ['whistling'] } },
      { kind: 'training', training: { weapons: [sword, sword] } },
      { kind: 'training', training: { languages: [sword] } },
    ]) expect(parsed(change)).toBeNull();
  });

  it('replaces only the named lists and drops empty ones', () => {
    const build = { ...fighterBuild(), training: { weapons: [sword], languages: [ref('language', 'draconic')] } };
    expect(applyChange(build, { kind: 'training', training: { weapons: [] } }).training).toEqual({ languages: [ref('language', 'draconic')] });
    expect('training' in applyChange(build, { kind: 'training', training: { weapons: [], languages: [] } })).toBe(false);
    expect(applyChange(build, { kind: 'alignment', to: 'neutral' }).alignment).toBe('neutral');
  });

  it('collects accepted facts without touching the build', () => {
    const facts: DmProposal = { ...proposal, items: [{ id: 'p1', label: '', change: { kind: 'profile', profile: { age: '120', faith: '' } }, comment: '' }, { id: 'p2', label: '', change: { kind: 'profile', profile: { age: '121' } }, comment: '' }] };
    expect(acceptedProfile(facts, new Set(['p1']))).toEqual({ age: '120', faith: '' });
    expect(acceptedProfile(facts, new Set(['p1', 'p2']))).toEqual({ age: '121', faith: '' });
    expect(changesBuild(facts.items[0].change)).toBe(false);
    expect(patchProfile({ faith: 'The Lantern', eyes: 'green', lifestyle: 'poor' }, { age: '120', faith: '', lifestyle: '' })).toEqual({ eyes: 'green', age: '120' });
  });
});
