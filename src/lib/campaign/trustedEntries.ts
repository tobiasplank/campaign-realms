/**
 * Experience points players enter themselves (campaign rule
 * playerAdvancement 'trusted') count at once, but their messages leave with
 * the message retention. Every open DM page therefore takes them into the
 * advancement ledger; each entry counts exactly once, whichever page is
 * first (`foldTrustedEntries`).
 */
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { fetchCampaignRecords } from '../characters/client';
import { openGrantedSection } from '../characters/sharing';
import { xpForLevel } from '../rules/srd521/advancement';
import { foldTrustedEntries, openRequests, type AdvancementLedger, type LedgerEntry, type StartXp } from './advancements';
import { fetchCharacterRules, loadAdvancementEntries, loadAdvancementRequests, loadLedger, updateLedger, type OpenLedger } from './advancementStore';
import type { CampaignKeys } from './keys';
import { countsAtOnce, type CampaignCharacterRules } from './rules';

type EntryMeta = () => Pick<LedgerEntry, 'id' | 'at'>;

interface Takeover {
  /** How many entries `fold` takes in */
  count: number;
  fold: (ledger: AdvancementLedger) => AdvancementLedger;
}

const NOTHING: Takeover = { count: 0, fold: (ledger) => ledger };

/**
 * What a DM page takes into `ledger` now. A character without an entry is
 * left alone while its start is unknown: the sheet can't be read, or an older
 * entry of its player is under a key this member has no copy of. A page that
 * can read all of it takes them. Only the characters an award names
 * (`awarded`, with their start) get their first entry now in any case, so
 * whatever is readable goes in before it.
 */
async function prepareTakeover(campaignId: string, keys: CampaignKeys, identity: Identity, rules: CampaignCharacterRules, ledger: AdvancementLedger, meta: EntryMeta, awarded: ReadonlyMap<string, number> = new Map()): Promise<Takeover> {
  if (!countsAtOnce(rules, { kind: 'xp' })) return NOTHING;
  const { requests, locked } = await loadAdvancementEntries(campaignId, keys, identity);
  const handled = new Set(ledger.handled);
  if (requests.every((entry) => handled.has(entry.id) || entry.request.kind !== 'xp')) return NOTHING;

  const records = await fetchCampaignRecords(campaignId);
  const owners = new Map(records.map((record) => [record.id, record.owner.id]));
  const open = openRequests(ledger, requests, owners).filter((entry) => countsAtOnce(rules, entry.request));
  const unread = new Set(locked.flatMap((entry) => (handled.has(entry.id) ? [] : [entry.senderId])));
  // Before its first ledger entry a character starts at the threshold of its sheet's level
  const start = new Map<string, number>();
  for (const record of records) {
    if (ledger.characters[record.id] || !open.some((entry) => entry.request.characterId === record.id)) continue;
    if (!awarded.has(record.id) && unread.has(record.owner.id)) continue;
    const sheet = await openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys);
    const known = sheet.ok ? xpForLevel(sheet.value.build.level) : awarded.get(record.id);
    if (known !== undefined) start.set(record.id, known);
  }
  const ready = open.filter(({ request }) => ledger.characters[request.characterId] !== undefined || start.has(request.characterId));
  return ready.length === 0 ? NOTHING : { count: ready.length, fold: (current) => foldTrustedEntries(current, ready, (id) => start.get(id) ?? 0, meta) };
}

/** Takes over what waits and returns how many entries that were */
export async function processTrustedEntries(campaignId: string, keys: CampaignKeys, identity: Identity, meta: EntryMeta): Promise<number> {
  if (!keys.dmKeypair) return 0;
  const rules = await fetchCharacterRules(campaignId);
  if (!countsAtOnce(rules, { kind: 'xp' })) return 0;
  const ledger = await loadLedger(campaignId, keys, identity);
  if (ledger.unreadable) return 0;
  const takeover = await prepareTakeover(campaignId, keys, identity, rules, ledger.ledger, meta);
  if (takeover.count > 0) await updateLedger(campaignId, keys, identity, ledger, takeover.fold);
  return takeover.count;
}

/** An award waits: the level of these characters is unknown, and with it where their experience points start */
export class LevelUnknownError extends Error {
  /** For views that load this file only when they need it */
  override readonly name = 'LevelUnknownError' as const;
  constructor(readonly characterIds: readonly string[]) {
    super('level unknown');
  }
}

/** Levels of the sheets this member can read */
export async function sheetLevels(campaignId: string, characterIds: readonly string[], keys: CampaignKeys): Promise<Map<string, number>> {
  const levels = new Map<string, number>();
  for (const record of await fetchCampaignRecords(campaignId)) {
    if (!characterIds.includes(record.id)) continue;
    const sheet = await openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys);
    if (sheet.ok) levels.set(record.id, sheet.value.build.level);
  }
  return levels;
}

/**
 * Levels of the characters an award names: the one the page knows, else the
 * sheet's. Fails with `LevelUnknownError` where neither says it and `ledger`
 * doesn't know the character yet, because a guessed start would stay in the
 * ledger for good.
 */
export async function awardLevels(campaignId: string, keys: CampaignKeys, ledger: OpenLedger, levels: ReadonlyMap<string, number | undefined>): Promise<Map<string, number>> {
  const missing = [...levels].flatMap(([id, level]) => (level === undefined && !ledger.ledger.characters[id] ? [id] : []));
  const read = missing.length > 0 ? await sheetLevels(campaignId, missing, keys) : new Map<string, number>();
  const unknown = missing.filter((id) => !read.has(id));
  if (unknown.length > 0) throw new LevelUnknownError(unknown);
  return new Map([...levels].flatMap(([id, known]) => {
    const level = known ?? read.get(id);
    return level === undefined ? [] : [[id, level] as const];
  }));
}

/**
 * Saves an award of a DM role. What players entered themselves goes in
 * first: an award that wrote a character's first ledger entry before them
 * would count experience points twice that a level up already used.
 * `levels` names the awarded characters with the level the page knows
 * (`awardLevels`).
 */
export async function awardInLedger(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  ledger: OpenLedger,
  levels: ReadonlyMap<string, number | undefined>,
  change: (ledger: AdvancementLedger, startXp: StartXp) => AdvancementLedger,
): Promise<OpenLedger> {
  const start = new Map([...(await awardLevels(campaignId, keys, ledger, levels))].map(([id, level]) => [id, xpForLevel(level)]));
  const { fold } = await prepareTakeover(campaignId, keys, identity, await fetchCharacterRules(campaignId), ledger.ledger, () => ({ id: uuidV7(), at: new Date().toISOString() }), start);
  return updateLedger(campaignId, keys, identity, ledger, (current) => change(fold(current), (id) => start.get(id) ?? 0));
}

/** How many entered experience points still wait for a DM role: they would count once players enter theirs themselves */
export async function openXpProposals(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const [requests, ledger, records] = await Promise.all([loadAdvancementRequests(campaignId, keys, identity), loadLedger(campaignId, keys, identity), fetchCampaignRecords(campaignId)]);
  if (ledger.unreadable) throw new Error('ledger unreadable');
  return openRequests(ledger.ledger, requests, new Map(records.map((record) => [record.id, record.owner.id]))).filter((entry) => entry.request.kind === 'xp').length;
}
