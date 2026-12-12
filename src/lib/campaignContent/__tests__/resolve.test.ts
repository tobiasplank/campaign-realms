import { describe, expect, it } from 'vitest';
import { emptyRulesetManifest, type EntryPayload } from '../payload';
import {
  excludeSrdEntries,
  forgetContent,
  manifestEquals,
  resolveCampaignContent,
  restoreSrdEntries,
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

  it('hides removed entries and puts variants in place of their original', () => {
    const manifest = { ...emptyRulesetManifest(), excluded: ['srd:spell:wish'], overrides: { 'srd:monster:goblin-warrior': VARIANT } };
    const resolved = resolveCampaignContent(srd, manifest, content);
    expect(resolved.removed.map((entry) => entry.slug)).toEqual(['wish']);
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
  it('removes and restores SRD entries', () => {
    const base = { ...emptyRulesetManifest(), overrides: { 'srd:monster:goblin-warrior': VARIANT } };
    const removed = excludeSrdEntries(base, ['srd:monster:goblin-warrior', 'srd:spell:wish', 'srd:spell:wish', `campaign:${OWN}@1`]);
    expect(removed.excluded).toEqual(['srd:monster:goblin-warrior', 'srd:spell:wish']);
    expect(removed.overrides).toEqual({});
    expect(restoreSrdEntries(removed, ['srd:spell:wish']).excluded).toEqual(['srd:monster:goblin-warrior']);
  });

  it('forgets deleted content in overrides and character options', () => {
    const base = {
      ...emptyRulesetManifest(),
      overrides: { 'srd:monster:goblin-warrior': VARIANT },
      characterOptions: { [VARIANT]: { scope: 'all' as const }, [OWN]: { scope: 'all' as const } },
    };
    const next = forgetContent(base, VARIANT);
    expect(next.overrides).toEqual({});
    expect(Object.keys(next.characterOptions)).toEqual([OWN]);
    expect(manifestEquals(forgetContent(next, VARIANT), next)).toBe(true);
  });
});
