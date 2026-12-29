import { describe, expect, it } from 'vitest';
import { isOwnerCheckpointReason, sameRevisions, toCheckpointReason } from '../checkpoints';

const row = (section: string, revision: number, keyVersion = 1) => ({ section, revision, keyVersion });

describe('checkpoints', () => {
  it('matches the live sections only with the same revisions and key versions', () => {
    expect(sameRevisions([row('sheet', 3), row('card', 2)], [row('card', 2), row('sheet', 3)])).toBe(true);
    expect(sameRevisions([row('sheet', 3), row('card', 2)], [row('card', 2), row('sheet', 4)])).toBe(false);
    expect(sameRevisions([row('sheet', 3)], [row('sheet', 3, 2)])).toBe(false);
  });

  it('notices a story written after the checkpoint', () => {
    expect(sameRevisions([row('sheet', 3), row('card', 2)], [row('sheet', 3), row('card', 2), row('story', 1)])).toBe(false);
  });

  it('lets the owner ask only for their own moments', () => {
    expect(isOwnerCheckpointReason('manual')).toBe(true);
    expect(isOwnerCheckpointReason('before_change')).toBe(true);
    for (const reason of ['completed', 'approved', 'handover']) expect(isOwnerCheckpointReason(reason)).toBe(false);
    expect(toCheckpointReason('campaign_join')).toBe('campaign_join');
    expect(toCheckpointReason('other')).toBeNull();
  });
});
