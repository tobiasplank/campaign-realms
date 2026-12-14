/**
 * Initiative modifiers of player characters, read from their sheets (phase
 * P5d). The sheet is decrypted in the browser and derived with the same
 * rules content as the character page: the SRD as the campaign changed it
 * plus the content unlocked for the character. Players read their own
 * characters, DM roles every character whose sheet is shared with them.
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
import { deriveCharacterSheet } from '../rules/srd521/derive';
import { withRestChoices } from '../rules/srd521/restChoices';
import type { CharacterBuild, CharacterSheet } from '../rules/srd521/types';
import type { RulesContent } from '../rules/srd521/content';

export interface InitiativeInput {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  sources: readonly ContentSource[];
  /** The reader's own characters in this campaign */
  own: readonly CharacterRecord[];
  /** Characters of the campaign as DM roles see them; empty for players */
  shared: readonly CampaignCharacterRecord[];
}

/** A derived sheet with the rules content it was derived with */
export interface DerivedSheet {
  sheet: CharacterSheet;
  content: RulesContent;
}

/** Initiative modifier by character id; characters that can't be read are left out */
export async function loadInitiativeModifiers(input: InitiativeInput): Promise<Map<string, number>> {
  return new Map([...(await loadCharacterSheets(input))].map(([id, derived]) => [id, derived.sheet.initiative]));
}

/** Derived sheets by character id; characters that can't be read are left out */
export async function loadCharacterSheets(input: InitiativeInput): Promise<Map<string, DerivedSheet>> {
  const builds = new Map<string, CharacterBuild>();
  // Choices changed after a Long Rest (prepared spells) live in the play state, as on the character page
  const restChoices = new Map<string, Record<string, string[]>>();
  await Promise.all([
    ...input.own.map(async (record) => {
      const [sheet, play] = await Promise.all([
        openOwnSection(record.id, 'sheet', record.sections.sheet, input.identity).catch(() => null),
        openOwnSection(record.id, 'state', record.sections.state, input.identity).catch(() => null),
      ]);
      if (sheet?.ok) builds.set(record.id, sheet.value.build);
      if (play?.ok && play.value.restChoices) restChoices.set(record.id, play.value.restChoices);
    }),
    ...input.shared.map(async (record) => {
      const [sheet, play] = await Promise.all([
        openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, input.keys).catch(() => null),
        openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, input.keys).catch(() => null),
      ]);
      if (sheet?.ok && !builds.has(record.id)) builds.set(record.id, sheet.value.build);
      if (play?.ok && play.value.restChoices && !restChoices.has(record.id)) restChoices.set(record.id, play.value.restChoices);
    }),
  ]);
  const result = new Map<string, DerivedSheet>();
  if (builds.size === 0) return result;

  // Without campaign content the SRD alone counts, as on the character page
  const campaign = await Promise.all([loadCampaignLibrary(input.campaignId, input.keys, input.identity), fetchMemberships(input.campaignId)]).catch((err: unknown) => {
    console.error('[encounters] Loading the campaign content failed:', err);
    return null;
  });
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
      const choices = restChoices.get(characterId);
      result.set(characterId, { sheet: deriveCharacterSheet(choices ? withRestChoices(build, choices, content) : build, content), content });
    } catch (err) {
      console.error('[encounters] Deriving a sheet failed:', err);
    }
  }
  return result;
}
