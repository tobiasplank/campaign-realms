/**
 * Initiative modifiers of player characters, read from their sheets (phase
 * P5d). The sheet is decrypted in the browser and derived with the same
 * rules content as the character page: the SRD as the campaign changed it
 * plus the content unlocked for the character, then the inventory ledger,
 * worn items and rest choices as at the table (`campaignPlaySheet`, audit
 * WP-16). Players read their own characters, DM roles every character
 * whose sheet is shared with them.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchMemberships, partiesOf } from '../campaign/parties';
import { characterContentSources } from '../campaignContent/characterContent';
import { loadCampaignLibrary } from '../campaignContent/library';
import { openOwnSection } from '../characters/client';
import { openGrantedSection } from '../characters/sharing';
import type { CampaignCharacterRecord, CharacterRecord } from '../characters/wire';
import type { Identity } from '../crypto/identity';
import { createRulesContent, type ContentSource } from '../rules/srd521/content';
import { countingChanges, fetchInventory, openInventory, type OpenedEntry } from '../campaign/inventoryStore';
import { loadCurrencyBook } from '../campaign/currencyStore';
import { defaultCurrencyBook } from '../campaign/currency';
import { loadConditionSettings } from '../items/conditionStore';
import { defaultConditionSettings } from '../items/conditions';
import { campaignPlaySheet, type CarriedSource } from '../items/carried';
import type { CharacterPlayState } from '../play/state';
import type { CharacterBuild, CharacterSheet } from '../rules/srd521/types';
import type { RulesContent } from '../rules/srd521/content';

/** Parts a sheet was derived without because loading them failed */
export type SheetGap = 'content' | 'inventory';

export interface InitiativeInput {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  sources: readonly ContentSource[];
  /** The reader's own characters in this campaign */
  own: readonly CharacterRecord[];
  /** Characters of the campaign as DM roles see them; empty for players */
  shared: readonly CampaignCharacterRecord[];
  /** Told when sheets are derived without a part that failed to load (the assistant says so) */
  onGap?: (gap: SheetGap) => void;
}

/** A derived sheet with the rules content it was derived with */
export interface DerivedSheet {
  sheet: CharacterSheet;
  content: RulesContent;
  /** Inventory changes the sheet counts; absent when they could not be read */
  ledger?: CarriedSource;
}

/** Derived sheets by character id; characters that can't be read are left out */
export async function loadCharacterSheets(input: InitiativeInput): Promise<Map<string, DerivedSheet>> {
  const builds = new Map<string, CharacterBuild>();
  // Worn items and choices changed after a Long Rest (prepared spells) live in the play state, as on the character page
  const plays = new Map<string, CharacterPlayState>();
  await Promise.all([
    ...input.own.map(async (record) => {
      const [sheet, play] = await Promise.all([
        openOwnSection(record.id, 'sheet', record.sections.sheet, input.identity).catch(() => null),
        openOwnSection(record.id, 'state', record.sections.state, input.identity).catch(() => null),
      ]);
      if (sheet?.ok) builds.set(record.id, sheet.value.build);
      if (play?.ok) plays.set(record.id, play.value);
    }),
    ...input.shared.map(async (record) => {
      const [sheet, play] = await Promise.all([
        openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, input.keys).catch(() => null),
        openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, input.keys).catch(() => null),
      ]);
      if (sheet?.ok && !builds.has(record.id)) builds.set(record.id, sheet.value.build);
      if (play?.ok && !plays.has(record.id)) plays.set(record.id, play.value);
    }),
  ]);
  const result = new Map<string, DerivedSheet>();
  if (builds.size === 0) return result;

  // Without campaign content the SRD alone counts, as on the character page
  const [campaign, ledgers] = await Promise.all([
    Promise.all([loadCampaignLibrary(input.campaignId, input.keys, input.identity), fetchMemberships(input.campaignId)]).catch((err: unknown) => {
      console.error('[encounters] Loading the campaign content failed:', err);
      input.onGap?.('content');
      return null;
    }),
    loadLedgers(input, [...builds.keys()]).catch((err: unknown) => {
      console.error('[encounters] Reading the inventory failed:', err);
      input.onGap?.('inventory');
      return null;
    }),
  ]);
  for (const [characterId, build] of builds) {
    try {
      let content: RulesContent;
      if (campaign) {
        const [library, memberships] = campaign;
        const revisions = new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]));
        content = createRulesContent(characterContentSources(input.sources, library.ruleset.manifest, library.entries, revisions, { characterId, partyIds: partiesOf(characterId, memberships, true) }));
      } else {
        content = createRulesContent(input.sources);
      }
      const ledger = ledgers?.(characterId);
      result.set(characterId, { sheet: campaignPlaySheet(build, content, { ledger, play: plays.get(characterId) }), content, ...(ledger ? { ledger } : {}) });
    } catch (err) {
      console.error('[encounters] Deriving a sheet failed:', err);
    }
  }
  return result;
}

/** The ledger of each character the reader may read: own ones as owner, the others as DM role */
async function loadLedgers(input: InitiativeInput, characterIds: readonly string[]): Promise<(characterId: string) => CarriedSource> {
  const ownIds = new Set(input.own.map((record) => record.id));
  const own = characterIds.filter((id) => ownIds.has(id));
  const shared = characterIds.filter((id) => !ownIds.has(id));
  const open = async (ids: readonly string[], dm: boolean): Promise<OpenedEntry[]> =>
    ids.length === 0 ? [] : (await openInventory(input.campaignId, await fetchInventory(input.campaignId, ids), dm ? { kind: 'dm', keys: input.keys } : { kind: 'owner', identity: input.identity })).entries;
  const [ownEntries, sharedEntries, book, conditions] = await Promise.all([
    open(own, false),
    open(shared, true),
    loadCurrencyBook(input.campaignId, input.keys, input.identity)
      .then((loaded) => loaded.book)
      .catch(() => defaultCurrencyBook()),
    loadConditionSettings(input.campaignId, input.keys, input.identity)
      .then((loaded) => loaded.settings)
      .catch(() => defaultConditionSettings()),
  ]);
  return (characterId) => ({ changes: countingChanges(ownIds.has(characterId) ? ownEntries : sharedEntries, characterId, book, conditions), book, conditions });
}
