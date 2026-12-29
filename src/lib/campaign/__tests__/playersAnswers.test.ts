import { describe, expect, it } from 'vitest';
import { withoutApprovedSince } from '../players';

const answered = [
  { character_id: 'a', updated_at: '2026-12-29T15:00:00.123456+00:00' },
  { character_id: 'b', updated_at: '2026-12-29T15:00:00+00:00' },
];
const left = (approvals: { character_id: string; approved_at: string }[]) => withoutApprovedSince(answered, approvals).map((row) => row.character_id);

describe('withoutApprovedSince', () => {
  it('drops answers whose character was approved afterwards', () => {
    expect(left([{ character_id: 'a', approved_at: '2026-12-29T15:10:00+00:00' }])).toEqual(['b']);
  });

  it('keeps answers that came after the approval, and all without one', () => {
    expect(left([{ character_id: 'a', approved_at: '2026-12-29T14:59:59+00:00' }])).toEqual(['a', 'b']);
    expect(left([])).toEqual(['a', 'b']);
  });
});
