import { describe, expect, it } from 'vitest';
import { fighterBuild, loadSrdSources, makeBuild, ref } from '../../rules/srd521/__tests__/fixtures';
import { createRulesContent, withHeld } from '../../rules/srd521/content';
import { resolveBuild } from '../../rules/srd521/choices';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { validateCharacterBuild } from '../../rules/srd521/validate';
import { emptyRulesetManifest, type EntryPayload, type RulesetManifest } from '../payload';
import { ownKey, type OpenEntry } from '../resolve';
import { characterContentSources, contentDependencies, disabledPicks, ruleApplies, unlockForCharacters } from '../characterContent';

const sources = loadSrdSources();
const srdData = (kind: string, slug: string) => sources.find((source) => source.kind === kind && source.slug === slug)!.data as Record<string, unknown>;

const SUBCLASS = '0193a1b2-0000-7000-8000-0000000000b1';
const VARIANT = '0193a1b2-0000-7000-8000-0000000000b2';
const HIDDEN = '0193a1b2-0000-7000-8000-0000000000b3';
const FEAT = '0193a1b2-0000-7000-8000-0000000000b4';
const CHARACTER = '0193a1b2-0000-7000-8000-0000000000c1';
const LANGUAGE = '0193a1b2-0000-7000-8000-0000000000b5';

const payload = (name: string, data: Record<string, unknown>, lineageId = '0193a1b2-0000-7000-8000-0000000000f1'): EntryPayload => ({
  v: 1,
  lineageId,
  name: { de: name },
  description: { de: '' },
  data,
});

const rows: OpenEntry[] = [
  { id: SUBCLASS, kind: 'subclass', visibility: 'party', updatedAt: '', payload: payload('Riffkämpfer', { ...srdData('subclass', 'champion'), class: 'fighter' }) },
  { id: VARIANT, kind: 'species', visibility: 'party', updatedAt: '', payload: payload('Mensch der Küste', { ...srdData('species', 'human'), speed: 35 }, 'srd:species:human') },
  { id: HIDDEN, kind: 'feat', visibility: 'gm', updatedAt: '', payload: payload('Geheimtalent', { ...srdData('feat', 'alert'), category: 'origin' }) },
  { id: FEAT, kind: 'feat', visibility: 'party', updatedAt: '', payload: payload('Seebeine', { ...srdData('feat', 'alert'), category: 'origin' }) },
  // An invented language of the campaign's world (plan M7)
  { id: LANGUAGE, kind: 'language', visibility: 'party', updatedAt: '', payload: payload('Riffzunge', { rarity: 'standard', script: { de: 'Muschelkerben' } }) },
];
const revisions = new Map([
  [SUBCLASS, 2],
  [VARIANT, 1],
  [HIDDEN, 1],
  [FEAT, 1],
  [LANGUAGE, 1],
]);

const manifest = (patch: Partial<RulesetManifest>): RulesetManifest => ({ ...emptyRulesetManifest(), ...patch });
const build = (value: RulesetManifest, characterId: string | null = CHARACTER) =>
  createRulesContent(characterContentSources(sources, value, rows, revisions, { characterId }));

describe('characterContentSources', () => {
  it('offers nothing the campaign disabled, but keeps it for whoever holds it', () => {
    const content = build(manifest({ excluded: ['srd:class:wizard', 'srd:spell:fireball', 'srd:item:longsword'] }));
    const offered = (kind: 'class' | 'spell' | 'item') => content.list(kind).map((entry) => entry.ref);
    expect(offered('class')).not.toContain('srd:class:wizard');
    expect(offered('class')).toContain('srd:class:fighter');
    expect(offered('spell')).not.toContain('srd:spell:fireball');
    expect(offered('item')).not.toContain('srd:item:longsword');
    // Names, equipment and sheets still find it
    expect(content.get('class', 'wizard')?.disabled).toBe(true);
    expect(content.get('spell', 'fireball')).not.toBeNull();
    expect(content.get('item', 'longsword')).not.toBeNull();
    expect(content.all('item').map((entry) => entry.ref)).toContain('srd:item:longsword');
  });

  it('leaves the sheet of whoever has it as it was', () => {
    const stored = fighterBuild();
    const before = build(manifest({}));
    const after = build(manifest({ excluded: [...new Set(JSON.stringify(stored).match(/srd:[a-z]+:[a-z0-9-]+/g))] }));
    expect(after.disabled.length).toBeGreaterThan(2);
    expect(validateCharacterBuild(stored, after)).toEqual(validateCharacterBuild(stored, before));
    expect(deriveCharacterSheet(stored, after)).toEqual(deriveCharacterSheet(stored, before));
    expect(disabledPicks(stored, after).map((entry) => entry.ref)).toContain('srd:class:fighter');
    expect(disabledPicks(stored, before)).toEqual([]);
    // It stays among its own choices only
    expect(withHeld(after, stored).list('class').map((entry) => entry.ref)).toContain('srd:class:fighter');
    expect(after.list('class').map((entry) => entry.ref)).not.toContain('srd:class:fighter');
  });

  it('disables own content and variants the same way', () => {
    const own = build(manifest({ characterOptions: { [LANGUAGE]: { scope: 'all' } }, excluded: [ownKey(LANGUAGE)] }));
    const ref = `campaign:${LANGUAGE}@1`;
    expect(own.list('language').map((entry) => entry.ref)).not.toContain(ref);
    expect(own.get('language', ref)?.disabled).toBe(true);
    const variant = build(manifest({ overrides: { 'srd:species:human': VARIANT }, excluded: [ownKey(VARIANT)] }));
    expect(variant.list('species').map((entry) => entry.ref)).not.toContain('srd:species:human');
    expect(variant.get('species', 'human')?.name).toEqual({ de: 'Mensch der Küste' });
    // Players who can't read the variant don't get the original offered instead
    const hidden = build(manifest({ overrides: { 'srd:feat:alert': HIDDEN }, excluded: [ownKey(HIDDEN)] }));
    expect(hidden.list('feat').map((entry) => entry.ref)).not.toContain('srd:feat:alert');
  });

  it('puts variants the party can read in place of their original', () => {
    const content = build(manifest({ overrides: { 'srd:species:human': VARIANT } }));
    const human = content.get('species', ref('species', 'human'));
    expect(human?.ref).toBe('srd:species:human');
    expect(human?.name).toEqual({ de: 'Mensch der Küste' });
    expect(human?.data.speed).toBe(35);

    const hidden = build(manifest({ overrides: { 'srd:feat:alert': HIDDEN } }));
    expect(hidden.get('feat', 'alert')?.name.en).toBe('Alert');
  });

  it('adds unlocked campaign content the party can read, with the feat category from the data', () => {
    const locked = build(manifest({}));
    expect(locked.list('subclass').some((entry) => entry.ref.startsWith('campaign:'))).toBe(false);
    expect(locked.get('subclass', `campaign:${SUBCLASS}@2`)).toBeNull();

    const content = build(manifest({ characterOptions: { [SUBCLASS]: { scope: 'all' }, [FEAT]: { scope: 'all' }, [HIDDEN]: { scope: 'all' } } }));
    expect(content.get('subclass', `campaign:${SUBCLASS}@2`)?.name).toEqual({ de: 'Riffkämpfer' });
    expect(content.get('feat', `campaign:${FEAT}@1`)?.category).toBe('origin');
    expect(content.get('feat', `campaign:${HIDDEN}@1`)).toBeNull();
    expect(content.rejected).toEqual([]);
  });

  it('carries the assistant\'s mark of unlocked content, so readers see the AI tag only with the content', () => {
    const marked = rows.map((row) => (row.id === FEAT ? { ...row, payload: { ...row.payload, ai: 'assisted' as const } } : row));
    const locked = createRulesContent(characterContentSources(sources, manifest({}), marked, revisions, { characterId: CHARACTER }));
    expect(locked.get('feat', `campaign:${FEAT}@1`)).toBeNull();
    const content = createRulesContent(characterContentSources(sources, manifest({ characterOptions: { [FEAT]: { scope: 'all' }, [SUBCLASS]: { scope: 'all' } } }), marked, revisions, { characterId: CHARACTER }));
    expect(content.get('feat', `campaign:${FEAT}@1`)?.ai).toBe('assisted');
    expect(content.get('subclass', `campaign:${SUBCLASS}@2`)?.ai).toBeUndefined();
  });

  it('offers unlocked campaign languages among the standard languages, and SRD languages can be disabled', () => {
    const locked = build(manifest({}));
    expect(locked.get('language', `campaign:${LANGUAGE}@1`)).toBeNull();
    const content = build(manifest({ characterOptions: { [LANGUAGE]: { scope: 'all' } }, excluded: ['srd:language:dwarvish'] }));
    expect(content.get('language', `campaign:${LANGUAGE}@1`)?.name).toEqual({ de: 'Riffzunge' });
    const slot = resolveBuild(makeBuild(), content).slots.find((entry) => entry.id === 'languages');
    expect(slot?.options).toContain(`campaign:${LANGUAGE}@1`);
    expect(slot?.options).not.toContain('srd:language:dwarvish');
  });

  it('applies rules for single characters only to them', () => {
    const value = manifest({ characterOptions: { [FEAT]: { scope: { parties: [], characters: [CHARACTER] } } } });
    expect(build(value).get('feat', `campaign:${FEAT}@1`)).not.toBeNull();
    expect(build(value, null).get('feat', `campaign:${FEAT}@1`)).toBeNull();
    expect(ruleApplies({ scope: { parties: ['p1'], characters: [] } }, { characterId: null, partyIds: ['p1'] })).toBe(true);
  });
});

describe('campaign references in builds', () => {
  it('find the current revision and offer unlocked subclasses of SRD classes', () => {
    const content = build(manifest({ characterOptions: { [SUBCLASS]: { scope: 'all' } } }));
    // The build was saved when the subclass had revision 1
    const stored = makeBuild({ level: 3, class: ref('class', 'fighter'), choices: { 'class.subclass': [`campaign:${SUBCLASS}@1`] } });
    const resolved = resolveBuild(stored, content);
    const slot = resolved.slots.find((candidate) => candidate.id === 'class.subclass');
    expect(slot?.options).toContain(`campaign:${SUBCLASS}@2`);
    expect(resolved.build.choices['class.subclass']).toEqual([`campaign:${SUBCLASS}@2`]);
    expect(resolved.subclass?.name).toEqual({ de: 'Riffkämpfer' });
    expect(content.current(`campaign:${SUBCLASS}@1`)).toBe(`campaign:${SUBCLASS}@2`);
    expect(content.current('srd:class:fighter')).toBe('srd:class:fighter');
  });
});

describe('unlocking', () => {
  it('names the campaign content an entry needs', () => {
    expect(contentDependencies({ kind: 'subclass', payload: payload('x', { class: `campaign:${SUBCLASS}@3` }) })).toEqual([SUBCLASS]);
    expect(contentDependencies({ kind: 'subclass', payload: payload('x', { class: 'fighter' }) })).toEqual([]);
    expect(contentDependencies({ kind: 'background', payload: payload('x', { feat: { feat: `campaign:${FEAT}@1` } }) })).toEqual([FEAT]);
    // A feat choice unlocks every listed campaign feat
    expect(contentDependencies({ kind: 'background', payload: payload('x', { featChoice: { feats: ['alert', `campaign:${FEAT}@1`], category: 'general' } }) })).toEqual([FEAT]);
    const gear = {
      feat: { feat: 'alert' },
      tools: { fixed: ['thieves-tools', `campaign:${HIDDEN}@2`], choices: [] },
      startingEquipment: [{ key: 'a', coins: 0, items: [{ item: `campaign:${VARIANT}@1`, quantity: 1 }, { groups: ['gaming-set'], quantity: 1 }] }],
    };
    expect(contentDependencies({ kind: 'background', payload: payload('x', gear) })).toEqual([HIDDEN, VARIANT]);
    expect(contentDependencies({ kind: 'class', payload: payload('x', { tools: gear.tools, startingEquipment: gear.startingEquipment }) })).toEqual([HIDDEN, VARIANT]);
  });

  it('finds what effects name, but not spell lists or the classes of a spell', () => {
    const grants = [
      { type: 'proficiency', languages: [`campaign:${LANGUAGE}@1`] },
      { type: 'choice', key: 'a', choose: 'option', count: 1, options: [{ key: 'b', name: { de: 'x' }, grants: [{ type: 'cast-spells', spells: [{ level: 1, spell: `campaign:${FEAT}@1` }] }] }] },
      { type: 'choice', key: 'c', choose: 'cantrip', count: 1, spellList: `campaign:${SUBCLASS}@1` },
    ];
    expect(contentDependencies({ kind: 'species', payload: payload('x', { traits: [{ key: 't', grants }] }) })).toEqual([LANGUAGE, FEAT]);
    expect(contentDependencies({ kind: 'spell', payload: payload('x', { classes: [`campaign:${SUBCLASS}@1`] }) })).toEqual([]);
  });

  it('keeps existing rules and removes one entry', () => {
    const start = manifest({ characterOptions: { [FEAT]: { scope: { parties: [], characters: [CHARACTER] } } } });
    const next = unlockForCharacters(start, [SUBCLASS, FEAT]);
    expect(next.characterOptions).toEqual({ [FEAT]: { scope: { parties: [], characters: [CHARACTER] } }, [SUBCLASS]: { scope: 'all' } });
  });
});
