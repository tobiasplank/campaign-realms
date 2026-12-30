/**
 * Experience Points and granted levels in a campaign (plan
 * 20261206_plan_level_up.md, section 3, as built in step L5). Pure
 * functions; storage is in advancementStore.ts.
 *
 * - The DM's ledger is campaign content of kind 'advancements' (one per
 *   campaign, every member reads it). It holds the totals per character and
 *   a log of the latest entries. DM clients write it; the content signature
 *   shows which DM saved it.
 * - Players' entries are signed campaign messages of type 'advancement'
 *   (`AdvancementRequest`). With the campaign rule playerAdvancement
 *   'trusted' they count right away and every open DM page folds them into the
 *   ledger (trustedEntries.ts); with 'propose' they count once a DM accepts them.
 * - XP gifts of homebrew grants (phase M6) are added by a DM client once per
 *   character, gift and level (`gifts`, `addXpGift`).
 */
import { countsAtOnce, type CampaignCharacterRules } from './rules';
import { earnedLevel, xpForLevel } from '../rules/srd521/advancement';
import { hasOnly, isObject, UUID } from '../validate';

export const LEDGER_VERSION = 1;
export const REQUEST_VERSION = 1;

export const ADVANCEMENT_LIMITS = {
  /** Log entries the ledger keeps (oldest go first); totals stay */
  log: 300,
  /** Answered request ids the ledger remembers */
  handled: 1000,
  reason: 200,
  /** Highest XP total and the largest single award */
  xp: 1_000_000,
  characters: 200,
  /** Booked XP gifts per character */
  gifts: 400,
} as const;

export type AdvancementKind = 'xp' | 'level';

/** One award or correction */
export interface LedgerEntry {
  id: string;
  /** ISO time the DM client wrote it */
  at: string;
  /** User who gave it (the DM, or the player of a folded or accepted request) */
  by: string;
  kind: AdvancementKind;
  characters: string[];
  /** XP to add (may be negative to correct) or the granted level */
  amount: number;
  reason: string;
  /** Request (message id) this entry answers */
  request?: string;
}

export interface CharacterStanding {
  xp: number;
  /** Highest level the DM granted; null before the first grant */
  level: number | null;
}

export interface AdvancementLedger {
  v: typeof LEDGER_VERSION;
  characters: Record<string, CharacterStanding>;
  log: LedgerEntry[];
  /** Requests accepted, rejected or folded in */
  handled: string[];
  /** XP gifts of homebrew grants booked per character (`<key>@<level>`, phase M6); optional, older ledgers lack it */
  gifts?: Record<string, string[]>;
}

/** A player's entry for their own character */
export interface AdvancementRequest {
  v: typeof REQUEST_VERSION;
  kind: AdvancementKind;
  characterId: string;
  amount: number;
  reason: string;
  /** Level of the sheet when the entry was written; optional, older entries lack it */
  level?: number;
}

export const emptyLedger = (): AdvancementLedger => ({ v: LEDGER_VERSION, characters: {}, log: [], handled: [] });

const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isReason = (value: unknown): value is string => typeof value === 'string' && value.length <= ADVANCEMENT_LIMITS.reason;
const isLevel = (value: unknown): value is number => isInt(value, 1, 20);

/** XP of one entry: negative corrections allowed; levels 1 to 20 */
const isAmount = (kind: AdvancementKind, value: unknown) =>
  kind === 'xp' ? isInt(value, -ADVANCEMENT_LIMITS.xp, ADVANCEMENT_LIMITS.xp) && value !== 0 : isLevel(value);

function parseEntry(value: unknown): LedgerEntry | null {
  if (!isObject(value)) return null;
  const { id, at, by, kind, characters, amount, reason, request } = value;
  if (typeof id !== 'string' || !UUID.test(id) || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
  if (typeof by !== 'string' || !UUID.test(by) || (kind !== 'xp' && kind !== 'level') || !isAmount(kind, amount) || !isReason(reason)) return null;
  if (!Array.isArray(characters) || characters.length === 0 || characters.length > ADVANCEMENT_LIMITS.characters) return null;
  if (!characters.every((entry) => typeof entry === 'string' && UUID.test(entry))) return null;
  if (request !== undefined && (typeof request !== 'string' || !UUID.test(request))) return null;
  return { id, at, by, kind, characters: [...characters], amount: amount as number, reason, ...(request ? { request } : {}) };
}

export type LedgerParse = { ok: true; value: AdvancementLedger } | { ok: false; problems: string[] };

/** Checks a decrypted ledger; extra fields and invalid values are rejected */
export function parseAdvancementLedger(value: unknown): LedgerParse {
  if (!isObject(value) || value.v !== LEDGER_VERSION) return { ok: false, problems: ['v: unsupported'] };
  const keys = Object.keys(value);
  if (!hasOnly(value, ['v', 'characters', 'log', 'handled', 'gifts']) || !['v', 'characters', 'log', 'handled'].every((key) => keys.includes(key))) return { ok: false, problems: ['fields'] };
  const gifts = value.gifts === undefined ? undefined : parseGiftBookings(value.gifts);
  if (gifts === null) return { ok: false, problems: ['gifts'] };
  const { characters, log, handled } = value;
  if (!isObject(characters) || Object.keys(characters).length > ADVANCEMENT_LIMITS.characters) return { ok: false, problems: ['characters'] };
  const standings: Record<string, CharacterStanding> = {};
  for (const [id, standing] of Object.entries(characters)) {
    if (!UUID.test(id) || !isObject(standing) || !isInt(standing.xp, 0, ADVANCEMENT_LIMITS.xp) || !(standing.level === null || isLevel(standing.level))) {
      return { ok: false, problems: [`characters.${id}`] };
    }
    standings[id] = { xp: standing.xp, level: standing.level as number | null };
  }
  if (!Array.isArray(log) || log.length > ADVANCEMENT_LIMITS.log) return { ok: false, problems: ['log'] };
  const entries = log.map(parseEntry);
  if (entries.some((entry) => entry === null)) return { ok: false, problems: ['log.entry'] };
  if (!Array.isArray(handled) || handled.length > ADVANCEMENT_LIMITS.handled || !handled.every((id) => typeof id === 'string' && UUID.test(id))) {
    return { ok: false, problems: ['handled'] };
  }
  return { ok: true, value: { v: LEDGER_VERSION, characters: standings, log: entries as LedgerEntry[], handled: [...handled], ...(gifts ? { gifts } : {}) } };
}

const GIFT_ID = /^[a-z0-9:@._-]{1,300}@([1-9]|1[0-9]|20)$/i;

function parseGiftBookings(value: unknown): Record<string, string[]> | null {
  if (!isObject(value) || Object.keys(value).length > ADVANCEMENT_LIMITS.characters) return null;
  const result: Record<string, string[]> = {};
  for (const [id, list] of Object.entries(value)) {
    if (!UUID.test(id) || !Array.isArray(list) || list.length > ADVANCEMENT_LIMITS.gifts) return null;
    if (!list.every((entry) => typeof entry === 'string' && GIFT_ID.test(entry))) return null;
    result[id] = [...new Set(list as string[])];
  }
  return result;
}

/**
 * Adds an XP gift of a homebrew grant (phase M6) as an XP entry, once per
 * character and `giftId`; a gift already booked changes nothing, so a retry
 * after another DM client saved first can't count it twice.
 */
export function addXpGift(ledger: AdvancementLedger, characterId: string, giftId: string, entry: LedgerEntry, startXp: StartXp = noStart): AdvancementLedger {
  const booked = ledger.gifts?.[characterId] ?? [];
  if (booked.includes(giftId) || booked.length >= ADVANCEMENT_LIMITS.gifts) return ledger;
  const next = addLedgerEntry(ledger, entry, startXp);
  return { ...next, gifts: { ...(ledger.gifts ?? {}), [characterId]: [...booked, giftId] } };
}

export function parseAdvancementRequest(value: unknown): AdvancementRequest | null {
  if (!isObject(value) || value.v !== REQUEST_VERSION || !hasOnly(value, ['v', 'kind', 'characterId', 'amount', 'reason', 'level'])) return null;
  const { kind, characterId, amount, reason, level } = value;
  if ((kind !== 'xp' && kind !== 'level') || typeof characterId !== 'string' || !UUID.test(characterId)) return null;
  // Players add XP or ask for a level; corrections are the DM's
  if (!isAmount(kind, amount) || (kind === 'xp' && (amount as number) < 0) || !isReason(reason)) return null;
  if (level !== undefined && !isLevel(level)) return null;
  return { v: REQUEST_VERSION, kind, characterId, amount: amount as number, reason, ...(level !== undefined ? { level } : {}) };
}

/** A total within what the ledger keeps */
export const clampXp = (xp: number) => Math.min(ADVANCEMENT_LIMITS.xp, Math.max(0, xp));

/** The standing after one entry */
function applyStanding(standing: CharacterStanding, entry: Pick<LedgerEntry, 'kind' | 'amount'>): CharacterStanding {
  return entry.kind === 'xp' ? { ...standing, xp: clampXp(standing.xp + entry.amount) } : { ...standing, level: entry.amount };
}

/**
 * XP a character has before its first ledger entry: the threshold of the
 * level it joined or played at (plan section 12.1). Missing: 0.
 */
export type StartXp = (characterId: string) => number;
const noStart: StartXp = () => 0;
const startStanding = (id: string, startXp: StartXp): CharacterStanding => ({ xp: clampXp(startXp(id)), level: null });

const remember = (handled: readonly string[], id: string | undefined) =>
  id && !handled.includes(id) ? [...handled, id].slice(-ADVANCEMENT_LIMITS.handled) : [...handled];

/**
 * Adds an entry: totals change for every named character, the log keeps
 * the latest entries, and the request it answers counts as handled. A level
 * entry replaces the granted level (also lower, to correct a mistake). An
 * entry for a request that is already handled changes nothing, so a retry
 * after another DM client saved first can't count it twice.
 */
export function addLedgerEntry(ledger: AdvancementLedger, entry: LedgerEntry, startXp: StartXp = noStart): AdvancementLedger {
  if (entry.request && ledger.handled.includes(entry.request)) return ledger;
  // Sent again after a lost answer
  if (ledger.log.some(({ id }) => id === entry.id)) return ledger;
  const characters = { ...ledger.characters };
  for (const id of new Set(entry.characters)) characters[id] = applyStanding(characters[id] ?? startStanding(id, startXp), entry);
  return {
    v: LEDGER_VERSION,
    characters,
    log: [...ledger.log, entry].slice(-ADVANCEMENT_LIMITS.log),
    handled: remember(ledger.handled, entry.request),
    ...(ledger.gifts ? { gifts: ledger.gifts } : {}),
  };
}

/**
 * The entry a DM role writes to bring a character's XP to `total` from the
 * shown `current` total (XP bar on the sheet); null when nothing changes.
 */
export function xpTotalEntry(
  characterId: string,
  current: number,
  total: number,
  meta: Pick<LedgerEntry, 'id' | 'at' | 'by' | 'reason'>,
): LedgerEntry | null {
  const amount = clampXp(total) - clampXp(current);
  return amount === 0 ? null : { ...meta, kind: 'xp', characters: [characterId], amount };
}

/** Marks a request as answered without counting it */
export const rejectRequest = (ledger: AdvancementLedger, requestId: string): AdvancementLedger => ({ ...ledger, handled: remember(ledger.handled, requestId) });

/** A request with its message metadata, after the signature was checked */
export interface OpenRequest {
  id: string;
  senderId: string;
  createdAt: string;
  request: AdvancementRequest;
}

/**
 * Requests that still wait for an answer: not handled in the ledger and
 * sent by the owner of the character. `owners` maps character ids to
 * their owners.
 */
export function openRequests(ledger: AdvancementLedger, requests: readonly OpenRequest[], owners: ReadonlyMap<string, string>): OpenRequest[] {
  const handled = new Set(ledger.handled);
  return requests.filter((entry) => !handled.has(entry.id) && owners.get(entry.request.characterId) === entry.senderId);
}

type AdvancementRules = Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>;

/**
 * The start value seen from entries that counted before the ledger knew the
 * character: they were written at a lower level than the sheet has once
 * their experience points were used to level up, and must not count twice.
 */
const startBefore = (pending: readonly OpenRequest[], startXp: StartXp): StartXp => (id) =>
  Math.min(startXp(id), ...pending.flatMap(({ request }) => (request.characterId === id && request.level !== undefined ? [xpForLevel(request.level)] : [])));

/**
 * Takes the entries that already count into the ledger, oldest first.
 * Handled ones change nothing, so several DM pages doing this at once, or
 * one doing it again, count each entry exactly once.
 */
export function foldTrustedEntries(ledger: AdvancementLedger, open: readonly OpenRequest[], startXp: StartXp, meta: () => Pick<LedgerEntry, 'id' | 'at'>): AdvancementLedger {
  const handled = new Set(ledger.handled);
  const due = open.filter((entry) => entry.request.kind === 'xp' && !handled.has(entry.id)).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const start = startBefore(due, startXp);
  return due.reduce((next, entry) => {
    const { id, at } = meta();
    return addLedgerEntry(next, entryForRequest(entry, id, at), start);
  }, ledger);
}

/** The level a character may have by what DM roles granted; never below its sheet */
export const grantedUpTo = (standing: Pick<CharacterStanding, 'level'> | undefined, sheetLevel: number): number =>
  earnedLevel({ advancement: 'milestone', grantedLevel: standing?.level ?? null, floor: sheetLevel });

/**
 * A DM role grants a level or takes a granted one back, as long as the
 * character stands where the page showed it (`from`); otherwise the ledger
 * stays as it is. Requests the granted level answers count as handled.
 */
export function changeGrantedLevel(
  ledger: AdvancementLedger,
  { characterId, sheetLevel, from, to }: { characterId: string; sheetLevel: number; from: number; to: number },
  open: readonly OpenRequest[],
  meta: Pick<LedgerEntry, 'id' | 'at' | 'by' | 'reason'>,
): AdvancementLedger {
  if (to < sheetLevel || to === from || grantedUpTo(ledger.characters[characterId], sheetLevel) !== from) return ledger;
  const next = addLedgerEntry(ledger, { ...meta, kind: 'level', characters: [characterId], amount: to }, () => xpForLevel(sheetLevel));
  if (to < from) return next;
  return open.filter(({ request }) => request.characterId === characterId && request.kind === 'level' && request.amount <= to).reduce((current, entry) => rejectRequest(current, entry.id), next);
}

/** Latest experience points the player entered for the character themselves, newest first */
export const ownEntries = (ledger: AdvancementLedger, characterId: string, ownerId: string, count: number): LedgerEntry[] =>
  ledger.log
    .filter((entry) => entry.kind === 'xp' && entry.request !== undefined && entry.by === ownerId && entry.characters.includes(characterId))
    .slice(-count)
    .reverse();

/**
 * Where a character stands: the ledger (or the start value before its first
 * entry), plus (with 'trusted') the player's own XP entries no DM client has
 * folded in yet.
 */
export function standingOf(
  ledger: AdvancementLedger,
  characterId: string,
  pending: readonly OpenRequest[],
  rules: AdvancementRules,
  startXp: StartXp = noStart,
): CharacterStanding {
  const counting = pending.filter((entry) => entry.request.characterId === characterId && countsAtOnce(rules, entry.request));
  return counting.reduce((standing, entry) => applyStanding(standing, entry.request), ledger.characters[characterId] ?? startStanding(characterId, startBefore(counting, startXp)));
}

/** The ledger entry for an accepted or folded request */
export const entryForRequest = (request: OpenRequest, id: string, at: string): LedgerEntry => ({
  id,
  at,
  by: request.senderId,
  kind: request.request.kind,
  characters: [request.request.characterId],
  amount: request.request.amount,
  reason: request.request.reason,
  request: request.id,
});

/**
 * True when a character has an advancement waiting: its player's entry
 * still waits for a DM, or the XP or granted level already allow a level
 * the sheet doesn't have yet. `level` is the sheet's level; `pending` are
 * the open requests of the campaign.
 */
export function advancementWaiting(
  ledger: AdvancementLedger,
  characterId: string,
  level: number,
  pending: readonly OpenRequest[],
  rules: AdvancementRules,
): boolean {
  if (rules.advancement === 'free') return false;
  const own = pending.filter((entry) => entry.request.characterId === characterId);
  // Trusted XP entries count at once; every other entry waits for a DM
  if (own.some((entry) => !countsAtOnce(rules, entry.request))) return true;
  const standing = standingOf(ledger, characterId, own, rules, () => xpForLevel(level));
  return earnedLevel({ advancement: rules.advancement, xp: standing.xp, grantedLevel: standing.level, floor: level }) > level;
}
