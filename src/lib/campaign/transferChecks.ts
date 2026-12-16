/**
 * Transfers checked by a DM browser (audit WP-05c,
 * documentation/20261214_audit_fixplan.md).
 *
 * Deposits into a party storage, gifts and trades of members wait until a DM
 * browser confirms them (`check_inventory_transfer`); until then no reader
 * counts them, afterwards every reader counts them in full. Only a DM
 * browser reads both sides, so it checks that every giving character holds
 * what it gives (starting equipment plus the ledger), and that the sides
 * match. Givers whose starting equipment can't be derived here (NPCs,
 * unreadable sheets) wait for a DM role's word, unless a DM role wrote or
 * accepted the transfer for them.
 *
 * Gifts of homebrew grants (phase M6) wait the same way: they are confirmed
 * only when the character's approved build owes exactly that gift for that
 * level and no earlier booking of it counts.
 */
import type { Identity } from '../crypto/identity';
import { fetchCampaignRecords } from '../characters/client';
import { loadWizardSources } from '../srd/wizardSources';
import { loadConditionSettings } from '../items/conditionStore';
import { activeStages, defaultStage, type ConditionSettings } from '../items/conditions';
import { fetchMemberKeys } from './memberKeys';
import { isCampaignDm } from '../rbac';
import { holdingsCover, sameLine, type Holdings } from './inventory';
import type { OwedGift } from '../rules/srd521/gifts';
import { defaultCurrencyBook, type CurrencyBook } from './currency';
import { loadCurrencyBook } from './currencyStore';
import { checkTransfer, entryValid, fetchInventory, fetchWaitingTransfers, holdingsOf, openInventory, type OpenedEntry } from './inventoryStore';
import { loadCharacterBases, type CharacterBase } from './startingEquipment';
import type { CampaignKeys } from './keys';

/** One waiting transfer: its entries (one per holder) */
export interface WaitingTransfer {
  distributionId: string;
  createdAt: string;
  entries: OpenedEntry[];
}

export type TransferVerdict = 'confirm' | 'decline' | 'unchecked';

/** Waiting transfers among opened entries, oldest first */
export function waitingTransfers(entries: readonly OpenedEntry[]): WaitingTransfer[] {
  const groups = new Map<string, WaitingTransfer>();
  for (const opened of entries) {
    const id = opened.entry.distributionId;
    if (opened.entry.checkState !== 'waiting' || opened.entry.status !== 'applied' || !id) continue;
    const group = groups.get(id) ?? { distributionId: id, createdAt: opened.entry.createdAt, entries: [] };
    group.entries.push(opened);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Character entries of a transfer that give something away */
export const giversOf = (transfer: WaitingTransfer): OpenedEntry[] =>
  transfer.entries.filter(({ entry, change }) => entry.characterId && (Object.values(change.coins).some((count) => count < 0) || change.items.some((item) => item.quantity < 0)));

/** Whether the transfer has the sides its kind needs: a deposit one storage and one character side, a trade two characters, a gift one character */
function complete(transfer: WaitingTransfer): boolean {
  const kinds = new Set(transfer.entries.map(({ change }) => change.kind));
  if (kinds.size !== 1) return false;
  const parties = transfer.entries.filter(({ entry }) => entry.partyId).length;
  const characters = transfer.entries.filter(({ entry }) => entry.characterId).length;
  if (kinds.has('deposit')) return parties === 1 && characters === 1;
  if (kinds.has('trade')) return parties === 0 && characters === 2;
  if (kinds.has('gift')) return parties === 0 && characters === 1;
  return false;
}

export interface VerdictContext {
  /** Every entry of the givers and the transfer (to check matching sides) */
  all: readonly OpenedEntry[];
  book: CurrencyBook;
  conditions: ConditionSettings | null;
  /** A giver's holdings without the waiting transfers; null when they can't be derived here */
  holdings: (characterId: string) => Holdings | null;
  /** Whether a user has a DM role in the campaign */
  isDm: (userId: string) => boolean;
  /** Gifts a character's approved build owes; null when they can't be derived here */
  gifts: (characterId: string) => readonly OwedGift[] | null;
}

/**
 * A booked gift: the build owes exactly these coins and items for that
 * level (`entryValid` already declines later bookings of the same gift);
 * 'unchecked' while the owed gifts can't be derived (sheet not approved)
 */
function judgeGift(transfer: WaitingTransfer, context: VerdictContext): TransferVerdict {
  const { entry, change } = transfer.entries[0];
  const owed = entry.characterId ? context.gifts(entry.characterId) : null;
  if (!owed) return 'unchecked';
  const gift = change.gift && owed.find((candidate) => candidate.key === change.gift!.key && candidate.level === change.gift!.level);
  if (!gift) return 'decline';
  return sameLine(change, { coins: { ...gift.coins }, items: gift.items.map((item) => ({ ...item })) }) ? 'confirm' : 'decline';
}

/**
 * Confirm when every giver holds what it gives; decline transfers whose
 * sides don't match or whose givers lack something; 'unchecked' when a
 * giver's holdings can't be derived and no DM role wrote or accepted it.
 */
export function judgeTransfer(transfer: WaitingTransfer, context: VerdictContext): TransferVerdict {
  if (!complete(transfer) || !transfer.entries.every((opened) => entryValid(opened, context.all, context.book, context.conditions))) return 'decline';
  if (transfer.entries[0].change.kind === 'gift') return judgeGift(transfer, context);
  const fallback = defaultStage(activeStages(context.conditions))?.id ?? null;
  let unchecked = false;
  for (const giver of giversOf(transfer)) {
    const holdings = context.holdings(giver.entry.characterId!);
    if (!holdings) {
      const vouched = context.isDm(giver.entry.authorId) || (giver.entry.decidedBy !== null && context.isDm(giver.entry.decidedBy));
      if (!vouched) unchecked = true;
      continue;
    }
    if (!holdingsCover(holdings, giver.change, fallback)) return 'decline';
  }
  return unchecked ? 'unchecked' : 'confirm';
}

export interface CheckResult {
  confirmed: number;
  declined: number;
  /** Transfers left for a DM role's word */
  unchecked: number;
}

/**
 * Checks every waiting transfer, oldest first. Runs in every open DM
 * browser; the server lets only one decide each transfer. A confirmed
 * transfer counts for the next one, so a giver can't spend the same coins
 * twice.
 */
export async function processTransferChecks(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<CheckResult> {
  const result: CheckResult = { confirmed: 0, declined: 0, unchecked: 0 };
  if (!keys.dmKeypair) return result;
  const waitingResponse = await fetchWaitingTransfers(campaignId);
  if (waitingResponse.entries.length === 0) return result;
  const waiting = await openInventory(campaignId, waitingResponse, { kind: 'dm', keys });
  // Entries that can't be opened are declined, so they don't wait forever
  const openedIds = new Set(waiting.entries.map((opened) => opened.entry.id));
  const broken = new Set(waitingResponse.entries.filter((entry) => !openedIds.has(entry.id) && entry.distributionId).map((entry) => entry.distributionId!));
  for (const distributionId of broken) {
    if (await checkTransfer(campaignId, distributionId, false).catch(() => false)) result.declined++;
  }
  const transfers = waitingTransfers(waiting.entries).filter((transfer) => !broken.has(transfer.distributionId));
  if (transfers.length === 0) return result;

  const [book, conditions, members, records, sources] = await Promise.all([
    loadCurrencyBook(campaignId, keys, identity)
      .then((loaded) => loaded.book)
      .catch(() => defaultCurrencyBook()),
    loadConditionSettings(campaignId, keys, identity)
      .then((loaded) => loaded.settings)
      .catch(() => null),
    fetchMemberKeys(campaignId),
    fetchCampaignRecords(campaignId),
    // Without the SRD sources no sheet can be derived; the givers then wait for a DM role
    loadWizardSources().catch((err: unknown) => {
      console.error('[inventory] Loading the SRD sources failed:', err);
      return null;
    }),
  ]);
  // Givers need their holdings, receivers of gifts their owed gifts and earlier bookings
  const giverIds = [
    ...new Set(
      transfers.flatMap((transfer) =>
        transfer.entries[0].change.kind === 'gift' ? transfer.entries.map((opened) => opened.entry.characterId!) : giversOf(transfer).map((opened) => opened.entry.characterId!),
      ),
    ),
  ];
  const givers = records.filter((record) => giverIds.includes(record.id));
  const [bases, ledger] = await Promise.all([
    (sources ? loadCharacterBases(campaignId, givers, keys, identity, sources) : Promise.resolve(new Map<string, CharacterBase>())).catch((err: unknown) => {
      console.error('[inventory] Deriving the starting equipment failed:', err);
      return new Map<string, CharacterBase>();
    }),
    giverIds.length > 0 ? fetchInventory(campaignId, giverIds).then((response) => openInventory(campaignId, response, { kind: 'dm', keys })) : Promise.resolve({ entries: [] }),
  ]);
  const dms = new Set(members.filter((member) => member.role && isCampaignDm(member.role)).map((member) => member.userId));
  // The ledger of the givers plus the transfers' own entries; confirmed ones are marked here as they are decided
  const all = new Map<string, OpenedEntry>([...ledger.entries, ...waiting.entries].map((opened) => [opened.entry.id, opened]));
  const entries = () => [...all.values()];

  for (const transfer of transfers) {
    const context: VerdictContext = {
      all: entries(),
      book,
      conditions,
      isDm: (userId) => dms.has(userId),
      holdings: (characterId) => {
        const base = bases.get(characterId);
        return base ? holdingsOf(entries(), characterId, book, base.equipment, conditions) : null;
      },
      gifts: (characterId) => bases.get(characterId)?.gifts ?? null,
    };
    const verdict = judgeTransfer(transfer, context);
    if (verdict === 'unchecked') {
      result.unchecked++;
      continue;
    }
    const decided = await checkTransfer(campaignId, transfer.distributionId, verdict === 'confirm').catch((err: unknown) => {
      console.error('[inventory] Checking a transfer failed:', err);
      return false;
    });
    if (!decided) continue;
    result[verdict === 'confirm' ? 'confirmed' : 'declined']++;
    for (const opened of transfer.entries) {
      all.set(opened.entry.id, { ...opened, entry: { ...opened.entry, checkState: verdict === 'confirm' ? 'confirmed' : 'declined', status: verdict === 'confirm' ? 'applied' : 'declined' } });
    }
  }
  return result;
}
