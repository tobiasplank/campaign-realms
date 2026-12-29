/**
 * Starting equipment of characters for DM roles (phase P2c): the coins and
 * items the sheet derives from the build. The inventory ledger adds its
 * changes on top. Sheets are opened with the DM key and derived with the
 * content each character may use. With them come the gifts of homebrew
 * grants the approved build owes (phase M6), which the transfer automat
 * checks booked gifts against.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignCharacterRecord } from '../characters/wire';
import { contentForCharacter, loadCampaignContext, type CampaignContext } from '../characters/campaignContext';
import { approvalTarget, openGrantedSection } from '../characters/sharing';
import { resolveBuild } from '../rules/srd521/choices';
import { deriveFromResolved } from '../rules/srd521/derive';
import { owedGifts, type OwedGift } from '../rules/srd521/gifts';
import type { ContentSource } from '../rules/srd521/content';
import type { CharacterSheetSection } from '../rules/srd521/parse';
import type { CharacterSheet } from '../rules/srd521/types';
import { buildUnreadable } from './decisionRules';
import type { CampaignKeys } from './keys';

export type StartingEquipment = CharacterSheet['equipment'];

export interface CharacterBase {
  equipment: StartingEquipment;
  /** Gifts the build owes; null while the current sheet waits for approval */
  gifts: OwedGift[] | null;
  level: number;
  /** Rules content it uses can't be read: equipment or gifts may be missing */
  incomplete: boolean;
}

/** Starting equipment and owed gifts by character id; characters whose sheet can't be opened are left out */
export async function loadCharacterBases(
  campaignId: string,
  records: readonly CampaignCharacterRecord[],
  keys: CampaignKeys,
  identity: Identity,
  sources: ContentSource[],
  loaded?: CampaignContext,
): Promise<Map<string, CharacterBase>> {
  // The rules check is large and only needed here, so pages that merely can load the bases don't carry it
  const { approvalNeed, loadApprovalRules, STRICT_APPROVAL } = await import('../characters/approvalNeed');
  const [context, approvals] = await Promise.all([
    loaded ?? loadCampaignContext(campaignId, keys, identity),
    loadApprovalRules(campaignId, keys, identity).catch((err: unknown) => {
      console.error('[inventory] Loading the approval rules failed:', err);
      return STRICT_APPROVAL;
    }),
  ]);
  const result = new Map<string, CharacterBase>();
  await Promise.all(
    records.map(async (record) => {
      try {
        const sheet = await openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys);
        if (!sheet.ok) return;
        const value: CharacterSheetSection = sheet.value;
        const content = contentForCharacter(sources, context, record.id);
        const resolved = resolveBuild(value.build, content);
        const { settled } = await approvalNeed(approvalTarget(record), sheet, content, approvals);
        result.set(record.id, { equipment: deriveFromResolved(resolved, content).equipment, gifts: settled ? owedGifts(resolved) : null, level: resolved.build.level, incomplete: buildUnreadable(value.build, context.library) });
      } catch (err) {
        console.warn('[inventory] Deriving the starting equipment failed:', record.id, err);
      }
    }),
  );
  return result;
}

/** Starting equipment by character id; characters whose sheet can't be opened are left out */
export async function loadStartingEquipment(
  campaignId: string,
  records: readonly CampaignCharacterRecord[],
  keys: CampaignKeys,
  identity: Identity,
  sources: ContentSource[],
): Promise<Map<string, StartingEquipment>> {
  const bases = await loadCharacterBases(campaignId, records, keys, identity, sources);
  return new Map([...bases].map(([id, base]) => [id, base.equipment]));
}
