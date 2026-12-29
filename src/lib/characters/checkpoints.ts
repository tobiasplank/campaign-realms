/**
 * Checkpoints of a player character: copies of its card, sheet and story
 * ciphertexts taken together at fixed moments (migration
 * 20261213233000_character_checkpoints.sql, more moments since
 * 20261228090000_checkpoints_at_every_change.sql). The server copies ciphertext
 * only; the owner's browser opens, restores and deletes them.
 */
import type { CharacterSectionName } from '../crypto/characterSections';
import type { StoredSection } from './wire';

export type CheckpointSection = Exclude<CharacterSectionName, 'state'>;

export const CHECKPOINT_SECTIONS: readonly CheckpointSection[] = ['sheet', 'card', 'story'];

export const CHECKPOINT_REASONS = ['completed', 'campaign_join', 'level_up', 'before_restore', 'manual', 'before_change', 'approved', 'handover'] as const;
export type CheckpointReason = (typeof CHECKPOINT_REASONS)[number];

/** Reasons the owner's browser may ask for; the others come from database triggers */
export const OWNER_CHECKPOINT_REASONS = ['level_up', 'before_restore', 'manual', 'before_change'] as const satisfies readonly CheckpointReason[];
export type OwnerCheckpointReason = (typeof OWNER_CHECKPOINT_REASONS)[number];

/** Checkpoints kept per character (the database removes the oldest beyond, the newest of each lasting moment last) */
export const MAX_CHECKPOINTS = 20;

export const toCheckpointReason = (value: unknown): CheckpointReason | null =>
  CHECKPOINT_REASONS.includes(value as CheckpointReason) ? (value as CheckpointReason) : null;

export const isOwnerCheckpointReason = (value: unknown): value is OwnerCheckpointReason =>
  OWNER_CHECKPOINT_REASONS.includes(value as OwnerCheckpointReason);

export interface StoredCheckpoint {
  id: string;
  reason: CheckpointReason;
  createdAt: string;
  /** Stored bytes (iv, ciphertext and signature), as the quota counts them */
  bytes: number;
  sections: Partial<Record<CheckpointSection, StoredSection>>;
  /** Same revisions as the live sections: restoring would change nothing */
  matchesCurrent: boolean;
}

/** Whether a checkpoint holds exactly the live revisions of every section */
export function sameRevisions(
  checkpoint: { section: string; keyVersion: number; revision: number }[],
  live: { section: string; keyVersion: number; revision: number }[],
): boolean {
  const key = (row: { section: string; keyVersion: number; revision: number }) => `${row.section}:${row.keyVersion}:${row.revision}`;
  const own = new Set(checkpoint.map(key));
  return own.size === live.length && live.every((row) => own.has(key(row)));
}
