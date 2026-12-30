/** Where a portrait's file lies: beside its character, or among the pictures of the campaign (plan 20261229_plan_npc_like_characters.md, section 5). */
import { describe, expect, it } from 'vitest';
import { portraitSource } from '../portrait';

describe('portrait files', () => {
  const file = { path: 'a/b.bin', key: 'k' };

  it('reads each from its own bucket, within that bucket\'s bounds', () => {
    expect(portraitSource(file)).toEqual({ url: '/api/assets/character-avatars/a/b.bin', bytes: 512 * 1024, edge: 1024 });
    expect(portraitSource({ ...file, shared: true })).toEqual({ url: '/api/assets/campaign-assets-secure/a/b.bin', bytes: 4 * 1024 * 1024, edge: 1600 });
  });
});
