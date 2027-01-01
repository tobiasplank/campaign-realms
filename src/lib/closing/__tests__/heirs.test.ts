/** Who carries on the campaigns of a deleted account (plan 20261225_plan_account_deletion.md). */
import { describe, expect, it } from 'vitest';
import type { OwnCampaign } from '../client';
import { candidatesOf, heirKeyId, heirsShown, missingKeys, outcomeOf, secretsLost } from '../heirs';

const DM = { id: 'dm', name: 'Dana', role: 'dm', mayOwn: true, readsSecrets: true, publicKeys: null } as const;
const NEW_DM = { id: 'new', name: 'Nele', role: 'dm', mayOwn: true, readsSecrets: false, publicKeys: null } as const;
const PLAYER = { id: 'player', name: 'Piet', role: 'player', mayOwn: true, readsSecrets: false, publicKeys: null } as const;
const GUEST = { id: 'guest', name: 'Gil', role: 'guest', mayOwn: true, readsSecrets: false, publicKeys: null } as const;
const NO_KEYS = new Map<string, never>();
const campaign = (others: OwnCampaign['others'], deputyId: string | null = null): OwnCampaign => ({ id: 'c', publicId: 'P', title: 'T', deputyId, dmKeyVersion: 1, picture: null, others });

describe('the heirs of a campaign', () => {
  it('offers DMs first and never guests', () => expect(candidatesOf(campaign([PLAYER, GUEST, DM])).map((member) => member.id)).toEqual(['dm', 'player']));

  it('says what happens without one', () => {
    expect(outcomeOf(campaign([]), {})).toEqual({ kind: 'alone' });
    expect(outcomeOf(campaign([GUEST]), {})).toEqual({ kind: 'nobody' });
    expect(outcomeOf(campaign([DM], 'dm'), { c: null })).toEqual({ kind: 'nobody' });
    // Somebody who left meanwhile inherits nothing
    expect(outcomeOf(campaign([PLAYER], 'gone'), {})).toEqual({ kind: 'nobody' });
  });

  it('passes by who is suspended or going as well', () => {
    const gone = campaign([{ ...DM, mayOwn: false }, PLAYER], 'dm');
    expect(candidatesOf(gone).map((member) => member.id)).toEqual(['player']);
    expect(outcomeOf(gone, {})).toEqual({ kind: 'nobody' });
    expect(heirsShown([gone], {}, NO_KEYS)).toEqual({ c: null });
  });

  it('tells the server who was shown, also where nothing was chosen', () => {
    expect(heirsShown([campaign([DM], 'dm'), { ...campaign([PLAYER]), id: 'd' }, { ...campaign([]), id: 'e' }], { d: 'player' }, NO_KEYS)).toEqual({ c: { id: 'dm', key: null }, d: { id: 'player', key: null }, e: null });
  });

  it('knows who becomes a DM and who lacks the key', () => {
    expect(outcomeOf(campaign([DM], 'dm'), {})).toMatchObject({ kind: 'heir', becomesDm: false, missing: false });
    expect(outcomeOf(campaign([PLAYER]), { c: 'player' })).toMatchObject({ kind: 'heir', becomesDm: true, missing: true });
    expect(missingKeys([campaign([NEW_DM, DM])], { c: 'new' }, NO_KEYS)).toEqual([{ campaign: campaign([NEW_DM, DM]), heir: NEW_DM }]);
    expect(missingKeys([campaign([NEW_DM, DM])], { c: 'dm' }, NO_KEYS)).toEqual([]);
  });

  it('sends the key along only for the one who is chosen and lacks it', () => {
    const key = { version: 1, wrapped: 'w', recipient: 'r' };
    const keys = new Map([[heirKeyId('c', 'new'), key], [heirKeyId('c', 'dm'), key]]);
    const at = [campaign([NEW_DM, DM, PLAYER])];
    expect(missingKeys(at, { c: 'new' }, keys)).toEqual([]);
    expect(heirsShown(at, { c: 'new' }, keys)).toEqual({ c: { id: 'new', key } });
    expect(heirsShown(at, { c: 'dm' }, keys)).toEqual({ c: { id: 'dm', key: null } });
    expect(heirsShown(at, { c: 'player' }, keys)).toEqual({ c: { id: 'player', key: null } });
    expect(heirsShown(at, { c: null }, keys)).toEqual({ c: null });
  });

  it('warns of lost notes only where nobody could open them', () => {
    const key = { version: 1, wrapped: 'w', recipient: 'r' };
    expect(secretsLost(campaign([PLAYER]), {}, NO_KEYS)).toBe(true);
    expect(secretsLost(campaign([PLAYER]), { c: 'player' }, NO_KEYS)).toBe(true);
    expect(secretsLost(campaign([PLAYER]), { c: 'player' }, new Map([[heirKeyId('c', 'player'), key]]))).toBe(false);
    // Another DM holds the key and hands it on, whoever takes over
    expect(secretsLost(campaign([PLAYER, DM]), { c: 'player' }, NO_KEYS)).toBe(false);
    expect(secretsLost(campaign([PLAYER, DM]), { c: null }, NO_KEYS)).toBe(false);
    expect(secretsLost(campaign([PLAYER, { ...DM, mayOwn: false }]), { c: null }, NO_KEYS)).toBe(true);
    expect(secretsLost(campaign([PLAYER, NEW_DM]), { c: null }, NO_KEYS)).toBe(true);
    // No secret notes yet, or nobody else to read them
    expect(secretsLost({ ...campaign([PLAYER]), dmKeyVersion: 0 }, {}, NO_KEYS)).toBe(false);
    expect(secretsLost(campaign([]), {}, NO_KEYS)).toBe(false);
  });
});
