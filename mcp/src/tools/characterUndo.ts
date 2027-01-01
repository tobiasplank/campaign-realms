/**
 * `character_undo` (plan 20261221_plan_next_stage/04, section 11, FB-16):
 * takes back the last `character_update` on a character in one step, also
 * one the user cancelled half way. Each part goes back the way it came
 * (undo.ts says how it is compared with what is stored): an unanswered
 * proposal is withdrawn, XP get a correcting ledger entry, coins and items a
 * counter entry, play values a second play request. What changed since
 * stays, and the answer says so.
 */
import type { Tool, ToolResult } from '../protocol';
import { campaignArg, count, InputError, only, optionalId, text } from '../input';
import { setXpTotal } from '../../../src/lib/campaign/advancementStore';
import { holdingsCover } from '../../../src/lib/campaign/inventory';
import { fetchInventory, recordInventoryChanges } from '../../../src/lib/campaign/inventoryStore';
import { closeProposal, saveProposal } from '../../../src/lib/characters/proposals';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { defaultConditionOf } from '../../../src/lib/items/carried';
import { sendPlayRequest } from '../../../src/lib/play/requests';
import { loadOwnCharacter, loadSharedCharacter, ownCharacter, type LoadedCharacter } from '../characterSource';
import type { OpenCampaign } from '../session';
import { STANDING_WAITS } from '../sheetText';
import { counterEntry, playBack, xpWithout, type UndoRecord } from '../undo';
import { storedProposal } from '../waitingProposal';
import { isFighting } from './characterUpdate';
import { explain, requireDm, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const REASON_MAX = 200;

interface Outcome {
  back: string[];
  kept: string[];
}

/** One part: null when it never arrived, otherwise what happened to it */
type Part = { back: string } | { kept: string } | null;

async function undoProposal({ revision, former }: NonNullable<UndoRecord['proposal']>, character: LoadedCharacter, open: OpenCampaign): Promise<Part> {
  const { response, key } = await storedProposal(open, character.id);
  const { proposal } = response;
  if (!proposal || proposal.revision < revision) return null;
  if (proposal.revision > revision) return { kept: 'the proposal: a DM changed it since' };
  if (proposal.status !== 'sent') return { kept: 'the proposal: the player answered it already. What they accepted is on the sheet; send the former values with character_update if they should come back' };
  const ctx = { campaignId: open.summary.id, characterId: character.id };
  if (former?.proposal) {
    await saveProposal(response, ctx, open.keys, open.identity, former.proposal, former.status, key);
    return { back: 'the points added to the proposal; the one that waited before is back' };
  }
  await closeProposal(ctx, revision);
  return former ? { kept: 'an older proposal it had replaced: nobody could read it any more, so it stays gone. The new proposal is taken back' } : { back: 'the proposal' };
}

async function undoXp(change: NonNullable<UndoRecord['xp']>, character: LoadedCharacter, open: OpenCampaign, reason: string): Promise<Part> {
  const { rules, standing } = character;
  if (character.standingWaits) return { kept: `the Experience Points: ${STANDING_WAITS[character.standingWaits]}` };
  if (!rules || !standing) return { kept: 'the Experience Points: they could not be loaded' };
  const total = xpWithout(change, standing.xp);
  if (total === null) return null;
  await setXpTotal({ campaignId: open.summary.id, characterId: character.id, ownerId: character.ownerId, level: character.section.build.level, rules, total, reason }, open.keys, open.identity);
  return { back: `Experience Points (${standing.xp} -> ${total})` };
}

async function undoInventory(change: NonNullable<UndoRecord['inventory']>, character: LoadedCharacter, open: OpenCampaign, reason: string): Promise<Part> {
  const { ledger, holdings, id } = character;
  if (!ledger || !holdings || character.missing.includes('inventory')) return { kept: 'coins and items: the inventory could not be loaded' };
  if (!ledger.changes.some((entry) => entry.id === change.id)) return null;
  const entry = { id: uuidV7(), characterId: id, ...counterEntry(change), reason };
  if (!holdingsCover(holdings, { v: 2, ...entry }, defaultConditionOf(ledger.conditions))) return { kept: 'coins and items: the character no longer holds everything that was added' };
  await recordInventoryChanges(open.summary.id, open.keys, open.identity, await fetchInventory(open.summary.id, [id]), [entry], null);
  return { back: 'coins and items' };
}

async function undoPlay(change: NonNullable<UndoRecord['play']>, character: LoadedCharacter, open: OpenCampaign): Promise<Part> {
  const { play, playKey, id } = character;
  const label = 'hit points and limited uses';
  if (!play || !playKey) return { kept: `${label}: the play values could not be loaded` };
  if (await isFighting(open, id)) return { kept: `${label}: the character is in the running fight` };
  const back = playBack(change, play);
  if (!back) return { kept: `${label}: they changed since` };
  await sendPlayRequest(playKey.key, id, playKey.keyVersion, { kind: 'change', patch: back.patch, ...(Object.keys(back.merge).length > 0 ? { merge: back.merge } : {}), at: Date.now() });
  return { back: `${label}; the player's app takes this over when it is open` };
}

/** Takes the parts back one by one, the last one written first; each part done leaves the record, so a repeated call goes on where this one stopped */
async function undo(record: UndoRecord, character: LoadedCharacter, open: OpenCampaign, reason: string): Promise<Outcome> {
  const outcome: Outcome = { back: [], kept: [] };
  const take = (part: Part) => {
    if (part && 'back' in part) outcome.back.push(part.back);
    else if (part) outcome.kept.push(part.kept);
  };
  try {
    if (record.play) take(await undoPlay(record.play, character, open));
    delete record.play;
    if (record.inventory) take(await undoInventory(record.inventory, character, open, reason));
    delete record.inventory;
    if (record.xp) take(await undoXp(record.xp, character, open, reason));
    delete record.xp;
    if (record.proposal) take(await undoProposal(record.proposal, character, open));
    delete record.proposal;
  } catch (err) {
    throw new Error(`Taking back stopped: ${explain(err)} ${outcome.back.length > 0 ? `Taken back so far: ${outcome.back.join('; ')}.` : 'Nothing was taken back.'} Call character_undo again to go on.`, { cause: err });
  }
  return outcome;
}

export function characterUndoTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'character_undo',
      title: 'Take back a character change',
      description:
        'DM roles: takes back in one step what the last character_update wrote for a character, also when the user cancelled that call half way: the proposal while the player has not answered it, Experience Points, coins and items, hit points and limited uses. Call it when the user cancelled a change or wants it back; call it again for the change before. Only changes of this assistant since signing in; what was changed since stays and is named in the answer. With "proposal" it takes back the proposal that waits for the player instead, whoever sent it and whenever: read it with character_read, show the user its points and ask first.',
      inputSchema: {
        type: 'object',
        properties: {
          campaign: { type: 'string', description: 'Campaign id from list_campaigns.' },
          id: { type: 'string', description: 'Character id, as given to character_update.' },
          proposal: { type: 'integer', minimum: 1, description: 'Revision of the waiting proposal as character_read shows it: takes back this proposal and nothing else.' },
          reason: { type: 'string', maxLength: REASON_MAX, description: 'Short reason shown at the XP and inventory entries, in the language of the players.' },
        },
        required: ['campaign', 'id'],
        additionalProperties: false,
      },
      writes: () => 5,
      async call(input) {
        only(input, ['campaign', 'id', 'reason', 'proposal']);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        if (!id) throw new InputError('"id" must be a character id from campaign_roster or character_list.');
        const reason = text(input, 'reason', REASON_MAX, false);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          if (input.proposal !== undefined) {
            const revision = count(input, 'proposal', 999_999_999);
            const { response } = await storedProposal(open, id);
            if (response.proposal?.status !== 'sent' || response.proposal.revision !== revision) return fail('Nothing was taken back: this proposal does not wait any more, or it changed since. Read the character again.');
            await closeProposal({ campaignId: open.summary.id, characterId: id }, revision);
            return { text: 'The proposal is taken back; the player no longer sees it. Nothing on the sheet changed.' };
          }
          const record = session.undo.last(publicId, id);
          if (!record) return { text: 'Nothing to take back: this assistant has written no change of this character since signing in.' };
          // The request on its way when the user cancelled may still arrive
          await record.settled;
          const own = await ownCharacter(id);
          const character = own ? await loadOwnCharacter(session, own, 'en') : await loadSharedCharacter(open, id, 'en');
          const { back, kept } = await undo(record, character, open, reason);
          session.undo.drop(record);
          if (back.length === 0 && kept.length === 0) return { text: 'Nothing had been written by the last change, so there is nothing to take back.' };
          return { text: [back.length > 0 ? `Taken back: ${back.join('; ')}.` : 'Nothing was taken back.', ...(kept.length > 0 ? [`Left as it is: ${kept.join('; ')}.`] : [])].join('\n') };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
