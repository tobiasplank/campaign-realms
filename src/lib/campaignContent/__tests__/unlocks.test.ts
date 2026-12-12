import { describe, expect, it } from 'vitest';
import { loadSrdSources, makeBuild } from '../../rules/srd521/__tests__/fixtures';
import { createRulesContent } from '../../rules/srd521/content';
import { emptyRulesetManifest, type EntryPayload, type RulesetManifest } from '../payload';
import type { OpenEntry } from '../resolve';
import { approvalRequiredPicks, characterContentSources, setCharacterOption, unlockRecipients, unlockVisibility } from '../characterContent';
import { planUnlockChanges, type UnlockRecipientsResponse } from '../unlocks';
import type { CampaignLibrary } from '../library';
import type { ContentHandle } from '../client';

const sources = loadSrdSources();
const srdData = (kind: string, slug: string) => sources.find((source) => source.kind === kind && source.slug === slug)!.data as Record<string, unknown>;

const FEAT = '0193a1b2-0000-7000-8000-0000000000d1';
const CHAR_A = '0193a1b2-0000-7000-8000-0000000000a1';
const CHAR_B = '0193a1b2-0000-7000-8000-0000000000a2';
const PARTY = '0193a1b2-0000-7000-8000-0000000000e1';

const payload: EntryPayload = { v: 1, lineageId: '0193a1b2-0000-7000-8000-0000000000f9', name: { en: 'Sea Legs' }, description: { en: '' }, data: { ...srdData('feat', 'alert'), category: 'origin' } };
const row = (visibility: OpenEntry['visibility']): OpenEntry => ({ id: FEAT, kind: 'feat', visibility, updatedAt: '', payload });
const manifest = (rule: RulesetManifest['characterOptions'][string]): RulesetManifest => ({ ...emptyRulesetManifest(), characterOptions: { [FEAT]: rule } });

const recipients: UnlockRecipientsResponse = {
  characters: [
    { characterId: CHAR_A, ownerId: 'user-a' },
    { characterId: CHAR_B, ownerId: 'user-b' },
  ],
  memberships: [
    { partyId: PARTY, characterId: CHAR_B, status: 'active' },
    { partyId: PARTY, characterId: CHAR_A, status: 'requested' },
  ],
  publicKeys: [],
};

const entry = (visibility: OpenEntry['visibility'], users: string[] = []): CampaignLibrary['entries'][number] => ({
  ...row(visibility),
  handle: {} as ContentHandle,
  rekeyRequired: false,
  recipients: users,
});

describe('scoped unlocks', () => {
  it('names the players of characters in scope; requests do not count', () => {
    expect([...unlockRecipients({ scope: { parties: [PARTY], characters: [] } }, recipients.characters, recipients.memberships)]).toEqual(['user-b']);
    expect([...unlockRecipients({ scope: { parties: [], characters: [CHAR_A] } }, recipients.characters, recipients.memberships)]).toEqual(['user-a']);
    expect(unlockRecipients({ scope: 'all' }, recipients.characters, recipients.memberships).size).toBe(0);
    expect(unlockVisibility({ scope: 'all' })).toBe('party');
    expect(unlockVisibility({ scope: { parties: [PARTY], characters: [] } })).toBe('selected');
  });

  it('plans re-encryption only where visibility or recipients differ', () => {
    const forParty = manifest({ scope: { parties: [PARTY], characters: [] } });
    expect(planUnlockChanges([entry('gm')], forParty, recipients)).toEqual([{ id: FEAT, visibility: 'selected', recipients: ['user-b'] }]);
    expect(planUnlockChanges([entry('selected', ['user-b'])], forParty, recipients)).toEqual([]);
    expect(planUnlockChanges([entry('selected', ['user-a', 'user-b'])], forParty, recipients)).toEqual([{ id: FEAT, visibility: 'selected', recipients: ['user-b'] }]);
    expect(planUnlockChanges([entry('selected', ['user-b'])], manifest({ scope: 'all' }), recipients)).toEqual([{ id: FEAT, visibility: 'party', recipients: [] }]);
    expect(planUnlockChanges([entry('party')], manifest({ scope: 'all' }), recipients)).toEqual([]);
  });

  it('takes selected content back to DM roles once its unlock is off, and re-keys after a member left', () => {
    expect(planUnlockChanges([entry('selected', ['user-b'])], emptyRulesetManifest(), recipients)).toEqual([{ id: FEAT, visibility: 'gm', recipients: [] }]);
    expect(planUnlockChanges([entry('gm'), entry('party')], emptyRulesetManifest(), recipients)).toEqual([]);
    const forParty = manifest({ scope: { parties: [PARTY], characters: [] } });
    expect(planUnlockChanges([{ ...entry('selected', ['user-b']), rekeyRequired: true }], forParty, recipients)).toEqual([{ id: FEAT, visibility: 'selected', recipients: ['user-b'] }]);
  });

  it('offers selected content to characters in scope, through a party or by name', () => {
    const value = manifest({ scope: { parties: [PARTY], characters: [] } });
    const content = (characterId: string, partyIds: string[]) =>
      createRulesContent(characterContentSources(sources, value, [row('selected')], new Map([[FEAT, 1]]), { characterId, partyIds }));
    expect(content(CHAR_B, [PARTY]).get('feat', `campaign:${FEAT}@1`)).not.toBeNull();
    expect(content(CHAR_A, []).get('feat', `campaign:${FEAT}@1`)).toBeNull();
    // DM-only content never counts, even when unlocked
    const hidden = createRulesContent(characterContentSources(sources, manifest({ scope: 'all' }), [row('gm')], new Map([[FEAT, 1]]), { characterId: CHAR_A }));
    expect(hidden.get('feat', `campaign:${FEAT}@1`)).toBeNull();
  });

  it('sets and removes rules together with dependencies', () => {
    const rule = { scope: { parties: [PARTY], characters: [] }, requiresApproval: true };
    const next = setCharacterOption(emptyRulesetManifest(), ['a', 'b'], rule);
    expect(next.characterOptions).toEqual({ a: rule, b: rule });
    expect(setCharacterOption(next, ['a'], null).characterOptions).toEqual({ b: rule });
  });

  it('finds picks the DM wants to approve', () => {
    const content = createRulesContent(characterContentSources(sources, manifest({ scope: 'all', requiresApproval: true }), [row('party')], new Map([[FEAT, 1]]), { characterId: CHAR_A }));
    const picked = makeBuild({ choices: { 'background.feat': [`campaign:${FEAT}@1`] } });
    expect(approvalRequiredPicks(picked, content).map((found) => found.ref)).toEqual([`campaign:${FEAT}@1`]);
    expect(approvalRequiredPicks(makeBuild({}), content)).toEqual([]);
  });
});
