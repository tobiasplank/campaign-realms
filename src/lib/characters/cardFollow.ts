/**
 * The card of an own character follows its sheet (redesign, step 17). A level
 * up stores the sheet first and the card after it; when the page was closed in
 * between, lists and the head of the sheet keep naming the former level. The
 * owner's page then stores the card once, never the sheet.
 */
import type { Identity } from '../crypto/identity';
import type { CharacterBuild } from '../rules/srd521/types';
import { CharacterApiError, fetchCharacterHead, saveSection, type SectionHandle, type SectionValues } from './client';
import { fetchProposal } from './proposals';
import type { CharacterRecord } from './wire';

type Card = SectionValues['card'];

export interface CardToFollow {
  record: Pick<CharacterRecord, 'id' | 'keyVersion' | 'campaignId'>;
  card: { value: Card; handle: SectionHandle };
  sheet: { build: CharacterBuild; handle: SectionHandle };
  /** Classes of the sheet as the rules resolve them, with the text the card shows */
  classes: readonly { level: number }[];
  classLabel: string;
}

/** Whether the character may be touched at all: complete, with its present owner, and nothing about to change it */
export const mayFollow = (record: Pick<CharacterRecord, 'status' | 'rekeyRequired' | 'handoverFrom' | 'editWaits'>): boolean =>
  record.status === 'complete' && !record.rekeyRequired && !record.handoverFrom && !record.editWaits;

/** The card as the sheet wants it; null when it fits already, or when a class can't be named */
export function followedCard({ card, sheet, classes, classLabel }: Pick<CardToFollow, 'card' | 'sheet' | 'classes' | 'classLabel'>): Card | null {
  const { level } = sheet.build;
  if (card.value.level === level) return null;
  // A class whose rules aren't here is left out, and the text would name the wrong ones
  if (classes.reduce((sum, entry) => sum + entry.level, 0) !== level) return null;
  return { ...card.value, level, classLabel };
}

/**
 * Stores the card when both sections are still the newest and no proposal of a
 * DM role is open. True when it was stored. Whatever fails, the card stays as
 * it is and the next opening tries again.
 */
export async function followSheet(from: CardToFollow, identity: Identity): Promise<boolean> {
  const next = followedCard(from);
  if (!next) return false;
  const { record, card, sheet } = from;
  try {
    if (record.campaignId && (await fetchProposal(record.campaignId, record.id)).proposal?.status === 'sent') return false;
    const now = await fetchCharacterHead(record.id);
    if (!now || now.npc || now.rekeyRequired || now.keyVersion !== record.keyVersion || now.campaignId !== record.campaignId) return false;
    if (now.card !== card.handle.revision || now.sheet !== sheet.handle.revision) return false;
    await saveSection(record.id, 'card', next, card.handle, identity);
    return true;
  } catch (err) {
    // Another window was faster: its card is the right one
    if (!(err instanceof CharacterApiError && err.status === 409)) console.error('[characters] Updating the card after its sheet failed:', err);
    return false;
  }
}
