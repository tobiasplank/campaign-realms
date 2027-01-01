/** Who carries on the campaigns of a deleted account (plan 20261225_plan_account_deletion.md). */
import { describe, expect, it } from 'vitest';
import type { OwnCampaign } from '../client';
import { candidatesOf, heirChanges, heirsShown, missingKeys, outcomeOf, settleHeirs, takeBack, type HeirUndo } from '../heirs';

const DM = { id: 'dm', name: 'Dana', role: 'dm', mayOwn: true, readsSecrets: true } as const;
const NEW_DM = { id: 'new', name: 'Nele', role: 'dm', mayOwn: true, readsSecrets: false } as const;
const PLAYER = { id: 'player', name: 'Piet', role: 'player', mayOwn: true, readsSecrets: false } as const;
const GUEST = { id: 'guest', name: 'Gil', role: 'guest', mayOwn: true, readsSecrets: false } as const;
const campaign = (others: OwnCampaign['others'], deputyId: string | null = null): OwnCampaign => ({ id: 'c', publicId: 'P', title: 'T', deputyId, picture: null, others });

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
    expect(heirsShown([gone], {})).toEqual({ c: null });
  });

  it('tells the server who was shown, also where nothing was chosen', () => {
    expect(heirsShown([campaign([DM], 'dm'), { ...campaign([PLAYER]), id: 'd' }, { ...campaign([]), id: 'e' }], { d: 'player' })).toEqual({ c: 'dm', d: 'player', e: null });
  });

  it('knows who becomes a DM and who lacks the key', () => {
    expect(outcomeOf(campaign([DM], 'dm'), {})).toMatchObject({ kind: 'heir', becomesDm: false, missing: false });
    expect(outcomeOf(campaign([PLAYER]), { c: 'player' })).toMatchObject({ kind: 'heir', becomesDm: true, missing: false });
    expect(missingKeys([campaign([NEW_DM, DM])], { c: 'new' })).toEqual(['c']);
    expect(missingKeys([campaign([NEW_DM, DM])], { c: 'dm' })).toEqual([]);
  });

  it('changes only what was chosen anew', () => {
    expect(heirChanges([campaign([DM], 'dm')], {})).toEqual([]);
    expect(heirChanges([campaign([DM], 'dm')], { c: null })).toEqual([{ campaignId: 'c', heirId: null, becomesDm: false }]);
    expect(heirChanges([campaign([PLAYER])], { c: 'player' })).toEqual([{ campaignId: 'c', heirId: 'player', becomesDm: true }]);
    expect(heirChanges([campaign([])], { c: null })).toEqual([]);
  });

  describe('settled', () => {
    /** A server with one campaign; `fails`: the call that breaks off, once */
    function server(others: OwnCampaign['others'], deputyId: string | null = null, fails: string | null = null) {
      let now = campaign(others, deputyId);
      const act = async (call: string, change: () => void) => {
        if (call === fails) {
          fails = null;
          throw new Error('broke off');
        }
        change();
      };
      const undos: HeirUndo[] = [];
      const actions = {
        changeRole: (_id: string, userId: string, role: 'dm' | 'player') => act(`${role} ${userId}`, () => void (now = { ...now, others: now.others.map((member) => (member.id === userId ? { ...member, role } : member)) })),
        setDeputy: (_id: string, userId: string | null) => act(`deputy ${userId}`, () => void (now = { ...now, deputyId: userId })),
      };
      const roles = () => Object.fromEntries(now.others.map((member) => [member.id, member.role]));
      return { list: () => [now], roles, undos, actions, settle: (heirs: Record<string, string | null>, list = [now]) => settleHeirs(list, heirs, undos, actions) };
    }
    const SECOND = { ...PLAYER, id: 'second' };

    it('remembers how it was, for an account that stays', async () => {
      const at = server([DM, PLAYER], 'dm');
      expect(await at.settle({ c: 'player' })).toBe(true);
      expect(at.undos).toEqual([{ campaignId: 'c', deputyId: 'dm', playerIds: ['player'] }]);
      expect(await at.settle({ c: 'player' })).toBe(false);
      expect(at.roles()).toEqual({ dm: 'dm', player: 'dm' });
    });

    it.each(['a new list', 'the list from before'])('leaves the chosen one DM when the first try broke off, with %s', async (which) => {
      const at = server([PLAYER], null, 'deputy player');
      const old = at.list();
      await expect(at.settle({ c: 'player' })).rejects.toThrow();
      await at.settle({ c: 'player' }, which === 'a new list' ? at.list() : old);
      expect(at.roles()).toEqual({ player: 'dm' });
      expect(at.list()[0].deputyId).toBe('player');
      expect(at.undos).toEqual([{ campaignId: 'c', deputyId: null, playerIds: ['player'] }]);
    });

    it.each([false, true])('is taken back (while the page unloads: %s)', async (unloading) => {
      const at = server([DM, PLAYER], 'dm');
      await at.settle({ c: 'player' });
      const sent: unknown[] = [];
      const note = (action: (...args: never[]) => Promise<unknown>) => async (...args: unknown[]) => {
        sent.push(args.at(-1));
        return action(...(args as never[]));
      };
      await takeBack(at.undos, { changeRole: note(at.actions.changeRole), setDeputy: note(at.actions.setDeputy) }, unloading);
      expect(at.roles()).toEqual({ dm: 'dm', player: 'player' });
      expect(at.list()[0].deputyId).toBe('dm');
      expect(sent).toEqual([unloading, unloading]);
    });

    it('lets an earlier choice play again', async () => {
      const at = server([PLAYER, SECOND]);
      await at.settle({ c: 'player' });
      await at.settle({ c: 'second' });
      expect(at.roles()).toEqual({ player: 'player', second: 'dm' });
      expect(at.undos[0].playerIds).toEqual(['second']);
    });

    it('also when the choice goes back to who was Co-Owner already', async () => {
      const at = server([DM, PLAYER], 'dm', 'deputy player');
      await expect(at.settle({ c: 'player' })).rejects.toThrow();
      await at.settle({ c: 'dm' });
      expect(at.roles()).toEqual({ dm: 'dm', player: 'player' });
      expect(at.undos[0]).toEqual({ campaignId: 'c', deputyId: 'dm', playerIds: [] });
    });
  });
});
