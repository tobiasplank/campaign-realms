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
import { freeTurn } from '../crypto/turns';
import { createRulesContent, type ContentSource } from '../rules/srd521/content';
import { countingChanges, fetchInventory, InventoryError, openInventory, type InventoryReader, type OpenedEntry } from '../campaign/inventoryStore';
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
  /** 'own': characters of others are derived without their ledger, for values it can't change (level, class) */
  ledgers?: 'all' | 'own';
  /** Told when sheets are derived without a part that failed to load (the assistant says so) */
  onGap?: (gap: SheetGap) => void;
}

/** A derived sheet with the rules content it was derived with */
export interface DerivedSheet {
  sheet: CharacterSheet;
  content: RulesContent;
  /** Revision of the stored sheet this one comes from */
  revision: number;
  /** Inventory changes the sheet counts; absent when they could not be read */
  ledger?: CarriedSource;
  build: CharacterBuild;
  /** The play state it counts: worn and attuned items, choices after a rest */
  play?: CharacterPlayState;
}

/** Derived sheets by character id; characters that can't be read are left out */
export async function loadCharacterSheets(input: InitiativeInput): Promise<Map<string, DerivedSheet>> {
  const builds = new Map<string, { build: CharacterBuild; revision: number }>();
  // Worn items and choices changed after a Long Rest (prepared spells) live in the play state, as on the character page
  const plays = new Map<string, CharacterPlayState>();
  await Promise.all([
    ...input.own.map(async (record) => {
      const [sheet, play] = await Promise.all([
        openOwnSection(record.id, 'sheet', record.sections.sheet, input.identity).catch(() => null),
        openOwnSection(record.id, 'state', record.sections.state, input.identity).catch(() => null),
      ]);
      if (sheet?.ok) builds.set(record.id, { build: sheet.value.build, revision: sheet.handle.revision });
      if (play?.ok) plays.set(record.id, play.value);
    }),
    ...input.shared.map(async (record) => {
      const [sheet, play] = await Promise.all([
        openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, input.keys).catch(() => null),
        openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, input.keys).catch(() => null),
      ]);
      if (sheet?.ok && !builds.has(record.id)) builds.set(record.id, { build: sheet.value.build, revision: sheet.handle.revision });
      if (play?.ok && !plays.has(record.id)) plays.set(record.id, play.value);
    }),
  ]);
  const result = new Map<string, DerivedSheet>();
  if (builds.size === 0) return result;

  const own = input.own.map((record) => record.id);
  // Without campaign content the SRD alone counts, as on the character page
  const [campaign, ledgers] = await Promise.all([
    Promise.all([loadCampaignLibrary(input.campaignId, input.keys, input.identity), fetchMemberships(input.campaignId)]).catch((err: unknown) => {
      console.error('[encounters] Loading the campaign content failed:', err);
      input.onGap?.('content');
      return null;
    }),
    loadLedgers(input, input.ledgers === 'own' ? own.filter((id) => builds.has(id)) : [...builds.keys()]).catch((err: unknown) => {
      console.error('[encounters] Reading the inventory failed:', err);
      input.onGap?.('inventory');
      return null;
    }),
  ]);
  for (const [characterId, { build, revision }] of builds) {
    await freeTurn();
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
      const play = plays.get(characterId);
      result.set(characterId, { sheet: campaignPlaySheet(build, content, { ledger, play, revision }), content, revision, build, ...(ledger ? { ledger } : {}), ...(play ? { play } : {}) });
    } catch (err) {
      console.error('[encounters] Deriving a sheet failed:', err);
    }
  }
  return result;
}

/** Ledgers loaded at the same time; more would hold up the page's other requests on a phone */
const LEDGER_LANES = 2;

/** The ledger of each character the reader may read: own ones as owner, the others as DM role */
async function loadLedgers(input: InitiativeInput, characterIds: readonly string[]): Promise<(characterId: string) => CarriedSource | undefined> {
  const ownIds = new Set(input.own.map((record) => record.id));
  const own = characterIds.filter((id) => ownIds.has(id));
  const shared = characterIds.filter((id) => !ownIds.has(id));
  // One answer per character: a long ledger is read in pieces, so the page can answer in between
  const open = async (ids: readonly string[], dm: boolean): Promise<OpenedEntry[]> => {
    const reader: InventoryReader = dm ? { kind: 'dm', keys: input.keys } : { kind: 'owner', identity: input.identity };
    const waiting = [...ids];
    const opening: ReturnType<typeof openInventory>[] = [];
    const lane = async () => {
      for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
        const response = await fetchInventory(input.campaignId, [id]).catch((err: unknown) => {
          // A character that left meanwhile must not cost the others their ledger
          if (err instanceof InventoryError && err.status === 404) return null;
          throw err;
        });
        // The next one loads while this one is opened
        if (response) opening.push(openInventory(input.campaignId, response, reader));
      }
    };
    await Promise.all(Array.from({ length: LEDGER_LANES }, lane));
    // Both sides of a trade have to be known before anything counts
    return (await Promise.all(opening)).flatMap((opened) => opened.entries);
  };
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
  const read = new Set(characterIds);
  return (characterId) => !read.has(characterId) ? undefined : ({ changes: countingChanges(ownIds.has(characterId) ? ownEntries : sharedEntries, characterId, book, conditions), book, conditions });
}
