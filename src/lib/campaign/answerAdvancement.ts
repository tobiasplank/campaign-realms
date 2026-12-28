/**
 * A DM role's answer to a player's request for experience or a level, from
 * the start page. Imported directly there: the list of files behind an
 * `import()` would weigh more on that page than this module.
 */
import { openGrantedSection } from '../characters/sharing';
import type { CampaignCharacterRecord } from '../characters/wire';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { xpForLevel } from '../rules/srd521/advancement';
import { addLedgerEntry, entryForRequest, rejectRequest, type AdvancementLedger, type OpenRequest } from './advancements';
import { loadLedger, notifyAdvancement, updateLedger, type OpenLedger } from './advancementStore';
import { AlreadyDecidedError } from './alreadyDecided';
import type { CampaignKeys } from './keys';

/** Neither the card nor the sheet of the character says its level */
export class LevelUnknownError extends Error {}

/** Ids of the entries this page tried to book, by request: a save may be stored although its answer got lost */
const tried = new Map<string, string>();

interface Answering {
  campaignId: string;
  identity: Identity;
  keys: CampaignKeys;
  ledger: OpenLedger;
  records: readonly CampaignCharacterRecord[];
}

/**
 * `cardLevel`: undefined when the character's card can't be opened; then the
 * sheet says it. Fails with `AlreadyDecidedError` when the stored ledger holds
 * an answer by now, whatever it was: nothing is booked and nobody is told.
 * Unless that answer is this page's own, booked without this page hearing it:
 * then the player is told now.
 */
export async function answerAdvancement(answering: Answering, open: OpenRequest, accepted: boolean, cardLevel: number | undefined): Promise<OpenLedger> {
  const { campaignId, identity, keys } = answering;
  const { characterId, kind } = open.request;
  // Only once: whoever takes the entry off the list tells, a second click finds it gone
  const tell = () => {
    if (tried.delete(open.id)) void notifyAdvancement(campaignId, kind === 'xp' ? 'xp_awarded' : 'level_granted', [characterId]);
  };
  try {
    const next = await book(answering, open, accepted, cardLevel);
    if (accepted) tell();
    return next;
  } catch (err) {
    const own = tried.get(open.id);
    const stored = own ? await loadLedger(campaignId, keys, identity).catch(() => null) : null;
    if (!stored?.ledger.log.some((entry) => entry.id === own)) throw err;
    tell();
    // Declining came too late even for the own booking
    if (!accepted) throw err;
    return stored;
  }
}

async function book({ campaignId, identity, keys, ledger, records }: Answering, open: OpenRequest, accepted: boolean, cardLevel: number | undefined): Promise<OpenLedger> {
  const { characterId } = open.request;
  /** Asked again when another browser saved in between, with what it saved */
  const undecided = (current: AdvancementLedger) => {
    if (current.handled.includes(open.id)) throw new AlreadyDecidedError();
    return current;
  };
  if (!accepted) return updateLedger(campaignId, keys, identity, ledger, (current) => rejectRequest(undecided(current), open.id));
  let level = cardLevel ?? null;
  if (level === null) {
    const record = records.find((entry) => entry.id === characterId);
    const sheet = record && (await openGrantedSection(characterId, 'sheet', record.sections.sheet, record.owner.signingKeys, keys));
    if (sheet?.ok) level = sheet.value.build.level;
  }
  // Asked only for a character's first entry, which starts from its level: never from a guessed one
  const startXp = () => {
    if (level === null) throw new LevelUnknownError();
    return xpForLevel(level);
  };
  const id = tried.get(open.id) ?? uuidV7();
  tried.set(open.id, id);
  return updateLedger(campaignId, keys, identity, ledger, (current) => addLedgerEntry(undecided(current), entryForRequest(open, id, new Date().toISOString()), startXp));
}
