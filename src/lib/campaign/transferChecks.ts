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
 * accepted the transfer for them. So do transfers that can't be opened yet
 * and those of givers whose ledger can't be read in full: after a change of
 * the DM key nothing is decided on half a ledger; the check runs again once
 * the entries are wrapped for the new key. The same holds while the
 * campaign's currencies, conditions or rules content can't be read.
 *
 * Papers on the table of a trade are handed over in the same step
 * (`confirmTransfer`, plan 20261221_plan_next_stage/07).
 *
 * Gifts of homebrew grants (phase M6) wait the same way: they are confirmed
 * only when the character's approved build owes exactly that gift for that
 * level and no earlier booking of it counts.
 */
import type { Identity } from '../crypto/identity';
import { campaignChanged } from '../api/shared';
import { fetchCampaignRecords } from '../characters/client';
import { loadWizardSources } from '../srd/wizardSources';
import { activeStages, defaultStage, type ConditionSettings } from '../items/conditions';
import { fetchMemberKeys } from './memberKeys';
import { isCampaignDm } from '../rbac';
import { holdingsCover, isEmptyLine, sameLine, type Holdings } from './inventory';
import { openTradePapers } from './tradePapers';
import { fetchTrades } from './trades';
import type { PaperStep } from '../documents/handover';
import type { OwedGift } from '../rules/srd521/gifts';
import type { CurrencyBook } from './currency';
import { decidesAlone, loadDecisionRules } from './decisionRules';
import { checkTransfer, InventoryError, entryHolder, entryValid, fetchInventory, fetchWaitingTransfers, holdingsOf, incompleteHolders, openInventory, outlookOf, type OpenedEntry, type UnreadEntry, type UnreadOutlook } from './inventoryStore';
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

/** A waiting transfer of which at least one side stays closed */
export interface UnreadTransfer {
  distributionId: string;
  createdAt: string;
  authorId: string;
  /** Ledger keys of both sides */
  holders: string[];
  outlook: UnreadOutlook;
}

/** Waiting transfers that can't be read in full, oldest first: a DM role can only wait or decline them */
export function unreadTransfers(entries: readonly OpenedEntry[], unread: readonly UnreadEntry[]): UnreadTransfer[] {
  const closed = new Map<string, UnreadEntry[]>();
  for (const item of unread) {
    const { distributionId, checkState, status } = item.entry;
    if (distributionId && checkState === 'waiting' && status === 'applied') closed.set(distributionId, [...(closed.get(distributionId) ?? []), item]);
  }
  return [...closed]
    .map(([distributionId, items]) => {
      const sides = [...items.map(({ entry }) => entry), ...entries.flatMap(({ entry }) => (entry.distributionId === distributionId ? [entry] : []))];
      return { distributionId, createdAt: sides[0].createdAt, authorId: sides[0].authorId, holders: sides.map(entryHolder), outlook: outlookOf(items) };
    })
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Holders whose ledger a check of the transfer needs: the givers, and who books a gift */
export const checkedHolders = (transfer: WaitingTransfer): string[] =>
  (transfer.entries[0].change.kind === 'gift' ? transfer.entries : giversOf(transfer)).map(({ entry }) => entryHolder(entry));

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

/** The entry of a deleted character or storage has no holder, so nobody is given it any more */
const sideGone = ({ entries }: WaitingTransfer): boolean => entries.length === 1 && entries[0].change.kind !== 'gift';

export interface VerdictContext {
  /** Every entry of the givers and the transfer (to check matching sides) */
  all: readonly OpenedEntry[];
  book: CurrencyBook;
  conditions: ConditionSettings | null;
  /** A giver's holdings without the waiting transfers; null when they can't be derived here */
  holdings: (characterId: string) => Holdings | null;
  /** Whether every entry of a character that may count, and the rules content of its sheet, could be opened */
  complete: (characterId: string) => boolean;
  /** Whether a user has a DM role in the campaign */
  isDm: (userId: string) => boolean;
  /** Gifts a character's approved build owes; null when they can't be derived in full here */
  gifts: (characterId: string) => readonly OwedGift[] | null;
}

/**
 * A booked gift: the build owes exactly these coins and items for that
 * level (`entryValid` already declines later bookings of the same gift);
 * 'unchecked' while the owed gifts can't be derived (sheet not approved) or
 * an earlier booking may be among entries that can't be read
 */
function judgeGift(transfer: WaitingTransfer, context: VerdictContext): TransferVerdict {
  const { entry, change } = transfer.entries[0];
  const owed = entry.characterId ? context.gifts(entry.characterId) : null;
  if (!owed) return 'unchecked';
  const gift = change.gift && owed.find((candidate) => candidate.key === change.gift!.key && candidate.level === change.gift!.level);
  if (!gift) return 'decline';
  if (!sameLine(change, { coins: { ...gift.coins }, items: gift.items.map((item) => ({ ...item })) })) return 'decline';
  return context.complete(entry.characterId!) ? 'confirm' : 'unchecked';
}

/**
 * Confirm when every giver holds what it gives; decline transfers whose
 * sides don't match or whose givers lack something; 'unchecked' when a
 * giver's holdings can't be derived and no DM role wrote or accepted it, or
 * when a giver's ledger can't be read in full.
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
    if (!context.complete(giver.entry.characterId!)) unchecked = true;
    else if (!holdingsCover(holdings, giver.change, fallback)) return 'decline';
  }
  return unchecked ? 'unchecked' : 'confirm';
}

/** What came of a DM role's yes: 'missing' when a paper is no longer what both sides saw, 'waiting' when this page can't tell yet, 'gone' when someone else decided */
export type ConfirmOutcome = 'confirmed' | 'missing' | 'waiting' | 'gone';

/** Books a transfer; for a negotiated trade together with the papers on its table */
export async function confirmTransfer(campaignId: string, transfer: WaitingTransfer, keys: CampaignKeys, identity: Identity): Promise<ConfirmOutcome> {
  const offers = transfer.entries.map(({ change }) => change.offers).find(Boolean);
  const characters = transfer.entries.flatMap(({ entry }) => entry.characterId ?? []);
  const book = async (steps?: PaperStep[]): Promise<ConfirmOutcome> => ((await checkTransfer(campaignId, transfer.distributionId, true, steps)) ? 'confirmed' : 'gone');
  if (!offers) return book();
  const attempt = async (): Promise<ConfirmOutcome> => {
    const { laid } = await fetchTrades(campaignId, characters[0]);
    const stored = laid.papers.filter((paper) => paper.distributionId === transfer.distributionId);
    if (stored.length === 0) return transfer.entries.every(({ change }) => isEmptyLine(change)) ? 'missing' : book();
    const [papers, { tradeSteps }] = await Promise.all([openTradePapers(campaignId, { ...laid, papers: stored }, identity, keys, () => null), import('../documents/tradeSteps')]);
    const result = await tradeSteps(campaignId, papers, characters, keys, identity);
    return result.state === 'ready' ? book(result.steps) : result.state;
  };
  for (let last = false; ; last = true) {
    try {
      const outcome = await attempt();
      if (last || outcome !== 'missing') return outcome;
      // Declining can't be taken back, so never on documents this page loaded earlier
      campaignChanged(campaignId);
    } catch (err) {
      // A new key of the document, or a step at the same moment: once more with what is there now
      if (last || !(err instanceof InventoryError) || err.status !== 409) throw err;
    }
  }
}

export interface CheckResult {
  confirmed: number;
  declined: number;
  /** How many of the declined ones failed because of a paper on the table */
  papers: number;
  /** How many of the declined ones lost the character or storage of a side */
  sides: number;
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
  const result: CheckResult = { confirmed: 0, declined: 0, papers: 0, sides: 0, unchecked: 0 };
  if (!decidesAlone(keys)) return result;
  const waitingResponse = await fetchWaitingTransfers(campaignId);
  if (waitingResponse.entries.length === 0) return result;
  const waiting = await openInventory(campaignId, waitingResponse, { kind: 'dm', keys });
  // Damaged entries are declined, no key will ever open them; the others wait for their new wrap
  const closed = (damaged: boolean) => new Set(waiting.unread.filter(({ entry, state }) => entry.distributionId && (state === 'damaged') === damaged).map(({ entry }) => entry.distributionId!));
  const broken = closed(true);
  const unopened = closed(false);
  for (const distributionId of unopened) if (!broken.has(distributionId)) result.unchecked++;
  for (const distributionId of broken) {
    if (await checkTransfer(campaignId, distributionId, false).catch(() => false)) result.declined++;
  }
  const transfers = waitingTransfers(waiting.entries).filter((transfer) => !broken.has(transfer.distributionId) && !unopened.has(transfer.distributionId));
  if (transfers.length === 0) return result;

  const { book, conditions, context: rules, unreadable, contentMissing } = await loadDecisionRules(campaignId, keys, identity);
  if (unreadable || contentMissing || !rules) {
    result.unchecked += transfers.length;
    return result;
  }
  const [members, records, sources] = await Promise.all([
    fetchMemberKeys(campaignId),
    fetchCampaignRecords(campaignId),
    // Without the SRD sources no sheet can be derived; the givers then wait for a DM role
    loadWizardSources().catch((err: unknown) => {
      console.error('[inventory] Loading the SRD sources failed:', err);
      return null;
    }),
  ]);
  // Givers need their holdings, receivers of gifts their owed gifts and earlier bookings
  const giverIds = [...new Set(transfers.flatMap(checkedHolders))];
  const givers = records.filter((record) => giverIds.includes(record.id));
  const [bases, ledger] = await Promise.all([
    (sources ? loadCharacterBases(campaignId, givers, keys, identity, sources, rules) : Promise.resolve(new Map<string, CharacterBase>())).catch((err: unknown) => {
      console.error('[inventory] Deriving the starting equipment failed:', err);
      return new Map<string, CharacterBase>();
    }),
    giverIds.length > 0 ? fetchInventory(campaignId, giverIds).then((response) => openInventory(campaignId, response, { kind: 'dm', keys })) : Promise.resolve({ entries: [], unread: [] }),
  ]);
  const dms = new Set(members.filter((member) => member.role && isCampaignDm(member.role)).map((member) => member.userId));
  // The ledger of the givers plus the transfers' own entries; confirmed ones are marked here as they are decided
  const all = new Map<string, OpenedEntry>([...ledger.entries, ...waiting.entries].map((opened) => [opened.entry.id, opened]));
  const entries = () => [...all.values()];
  const incomplete = incompleteHolders(ledger.unread);

  const decline = async ({ distributionId }: WaitingTransfer) => ((await checkTransfer(campaignId, distributionId, false)) ? ('declined' as const) : ('gone' as const));
  const decide = async (transfer: WaitingTransfer, verdict: Exclude<TransferVerdict, 'unchecked'>) => {
    if (verdict === 'decline') return decline(transfer);
    const outcome = await confirmTransfer(campaignId, transfer, keys, identity);
    if (outcome !== 'missing') return outcome;
    const declined = await decline(transfer);
    if (declined === 'declined') result.papers++;
    return declined;
  };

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
      complete: (characterId) => !incomplete.has(characterId) && !bases.get(characterId)?.incomplete,
      gifts: (characterId) => {
        const base = bases.get(characterId);
        return base && !base.incomplete ? base.gifts : null;
      },
    };
    const verdict = judgeTransfer(transfer, context);
    if (verdict === 'unchecked') {
      result.unchecked++;
      continue;
    }
    const outcome = await decide(transfer, verdict).catch((err: unknown) => {
      console.error('[inventory] Checking a transfer failed:', err);
      return 'gone' as const;
    });
    if (outcome === 'waiting') result.unchecked++;
    if (outcome === 'waiting' || outcome === 'gone') continue;
    result[outcome]++;
    if (outcome === 'declined' && sideGone(transfer)) result.sides++;
    for (const opened of transfer.entries) {
      all.set(opened.entry.id, { ...opened, entry: { ...opened.entry, checkState: outcome, status: outcome === 'confirmed' ? 'applied' : 'declined' } });
    }
  }
  return result;
}
