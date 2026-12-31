import { describe, expect, it } from 'vitest';
import { emptyRulesetManifest, parseRulesetManifest, type EntryPayload } from '../payload';
import {
  disableEntries,
  disableKeyOf,
  enableEntries,
  forgetContent,
  manifestEquals,
  resolveCampaignContent,
  withVariants,
  type OpenEntry,
  type SrdIndexEntry,
} from '../resolve';

const srd: SrdIndexEntry[] = [
  { kind: 'spell', slug: 'fireball', name: { en: 'Fireball', de: 'Feuerball' }, facts: { level: 3, school: 'evocation' } },
  { kind: 'spell', slug: 'wish', name: { en: 'Wish', de: 'Wunsch' }, facts: { level: 9, school: 'conjuration' } },
  { kind: 'monster', slug: 'goblin-warrior', name: { en: 'Goblin Warrior' }, facts: { challengeRating: 0.25 } },
];

const VARIANT = '0193a1b2-0000-7000-8000-0000000000a1';
const OWN = '0193a1b2-0000-7000-8000-0000000000a2';

const payload = (name: string, data: Record<string, unknown>, lineageId = '0193a1b2-0000-7000-8000-0000000000f1'): EntryPayload => ({
  v: 1,
  lineageId,
  name: { en: name },
  description: { en: '' },
  data,
});

const content: OpenEntry[] = [
  { id: VARIANT, kind: 'creature', visibility: 'gm', updatedAt: '2026-12-04T10:00:00Z', payload: payload('Goblin Boss', { challengeRating: 1 }, 'srd:monster:goblin-warrior') },
  { id: OWN, kind: 'spell', visibility: 'party', updatedAt: '2026-12-04T11:00:00Z', payload: payload('Sea Spray', { level: 1, school: 'evocation' }) },
];

describe('resolveCampaignContent', () => {
  it('starts with the full SRD plus own content', () => {
    const resolved = resolveCampaignContent(srd, emptyRulesetManifest(), content.slice(1));
    expect(resolved.entries.map((entry) => [entry.key, entry.source])).toEqual([
      ['srd:spell:fireball', 'srd'],
      ['srd:spell:wish', 'srd'],
      ['srd:monster:goblin-warrior', 'srd'],
      [OWN, 'campaign'],
    ]);
    expect(resolved.entries[3].facts).toEqual({ level: 1, school: 'evocation' });
  });

  it('hides disabled entries and puts variants in place of their original', () => {
    const manifest = { ...emptyRulesetManifest(), excluded: ['srd:spell:wish'], overrides: { 'srd:monster:goblin-warrior': VARIANT } };
    const resolved = resolveCampaignContent(srd, manifest, content);
    expect(resolved.disabled.map((entry) => entry.key)).toEqual(['srd:spell:wish']);
    const goblin = resolved.entries.find((entry) => entry.srdKey === 'srd:monster:goblin-warrior');
    expect(goblin).toMatchObject({ source: 'variant', contentId: VARIANT, kind: 'monster', facts: { challengeRating: 1 } });
    // The variant is not listed a second time as own content
    expect(resolved.entries.filter((entry) => entry.contentId === VARIANT)).toHaveLength(1);
    expect(resolved.missingOverrides).toEqual([]);
  });

  it('keeps the original when the variant cannot be opened or has another kind', () => {
    const missing = { ...emptyRulesetManifest(), overrides: { 'srd:monster:goblin-warrior': '0193a1b2-0000-7000-8000-0000000000a9' } };
    const resolved = resolveCampaignContent(srd, missing, []);
    expect(resolved.entries.find((entry) => entry.key === 'srd:monster:goblin-warrior')?.source).toBe('srd');
    expect(resolved.missingOverrides).toEqual(['srd:monster:goblin-warrior']);

    const wrongKind = { ...emptyRulesetManifest(), overrides: { 'srd:spell:fireball': VARIANT } };
    const mixed = resolveCampaignContent(srd, wrongKind, content);
    expect(mixed.entries.find((entry) => entry.key === 'srd:spell:fireball')?.source).toBe('srd');
    expect(mixed.entries.find((entry) => entry.contentId === VARIANT)?.source).toBe('campaign');
  });
});

describe('commoners', () => {
  it('lists the DM part with its profile', () => {
    const PROFILE = '0193a1b2-0000-7000-8000-0000000000b1';
    const GM = '0193a1b2-0000-7000-8000-0000000000b2';
    const commoner: OpenEntry[] = [
      { id: PROFILE, kind: 'commoner', visibility: 'party', updatedAt: '', payload: payload('Hanna', { part: 'profile' }) },
      { id: GM, kind: 'commoner', visibility: 'gm', updatedAt: '', payload: payload('Hanna', { part: 'gm', profile: PROFILE }) },
    ];
    const resolved = resolveCampaignContent([], emptyRulesetManifest(), commoner);
    expect(resolved.entries).toHaveLength(1);
    expect(resolved.entries[0]).toMatchObject({ contentId: PROFILE, gmContentId: GM, kind: 'commoner' });
    // Without its profile the DM part is still listed
    expect(resolveCampaignContent([], emptyRulesetManifest(), commoner.slice(1)).entries[0].contentId).toBe(GM);
  });
});

describe('manifest changes', () => {
  it('disables and enables SRD entries', () => {
    const off = disableEntries(emptyRulesetManifest(), ['srd:monster:goblin-warrior', 'srd:spell:wish', 'srd:spell:wish', `campaign:${OWN}@1`]);
    expect(off.excluded).toEqual(['srd:monster:goblin-warrior', 'srd:spell:wish']);
    expect(enableEntries(off, ['srd:spell:wish']).excluded).toEqual(['srd:monster:goblin-warrior']);
  });

  it('disables own content and variants without losing them, in the shape every page reads', () => {
    const base = { ...emptyRulesetManifest(), overrides: { 'srd:monster:goblin-warrior': VARIANT }, characterOptions: { [OWN]: { scope: 'all' as const } } };
    const all = resolveCampaignContent(srd, base, content);
    const keys = all.entries.filter((entry) => entry.source !== 'srd').map(disableKeyOf);
    const off = disableEntries(base, keys);
    expect(off).toMatchObject({ overrides: base.overrides, characterOptions: base.characterOptions });
    // Only SRD keys stand in the list: pages from before refuse anything else
    expect(off.excluded.every((key) => key.startsWith('srd:'))).toBe(true);
    expect(parseRulesetManifest(off)).toEqual({ ok: true, value: off });
    const resolved = resolveCampaignContent(srd, off, content);
    expect(resolved.disabled.map((entry) => [entry.contentId, entry.source])).toEqual([[VARIANT, 'variant'], [OWN, 'campaign']]);
    expect(resolved.entries.map((entry) => entry.key)).toEqual(['srd:spell:fireball', 'srd:spell:wish']);
    expect(resolveCampaignContent(srd, enableEntries(off, keys), content)).toEqual(all);
    // The key of the original takes its variant with it
    expect(disableEntries(base, ['srd:monster:goblin-warrior']).excluded).toEqual([keys[0]]);
  });

  it('keeps a disabled variant away also from those who cannot open it', () => {
    const off = disableEntries({ ...emptyRulesetManifest(), overrides: { 'srd:monster:goblin-warrior': VARIANT } }, ['srd:monster:goblin-warrior']);
    const resolved = resolveCampaignContent(srd, off, []);
    expect(resolved.disabled.map((entry) => entry.key)).toEqual(['srd:monster:goblin-warrior']);
  });

  it('brings a disabled SRD entry back with a new variant', () => {
    const off = disableEntries(emptyRulesetManifest(), ['srd:spell:wish']);
    const next = withVariants(off, { 'srd:spell:wish': OWN });
    expect(next).toMatchObject({ excluded: [], overrides: { 'srd:spell:wish': OWN } });
    expect(parseRulesetManifest(next).ok).toBe(true);
  });

  it('forgets deleted content in overrides and character options', () => {
    const base = {
      ...emptyRulesetManifest(),
      overrides: { 'srd:monster:goblin-warrior': VARIANT },
      characterOptions: { [VARIANT]: { scope: 'all' as const }, [OWN]: { scope: 'all' as const } },
    };
    const next = forgetContent(disableEntries(base, ['srd:monster:goblin-warrior']), VARIANT);
    expect(next.excluded).toEqual([]);
    expect(next.overrides).toEqual({});
    expect(Object.keys(next.characterOptions)).toEqual([OWN]);
    expect(manifestEquals(forgetContent(next, VARIANT), next)).toBe(true);
  });
});
