/**
 * Homebrew mechanics of campaign backgrounds (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, M3 open point). "Test
 * background" and its mechanics are invented.
 */
import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../content.ts';
import { resolveBuild } from '../choices.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { fighterBuild, loadSrdSources } from './fixtures.ts';
import { validateContentData, type Grant } from '../../../srd/schema.ts';

const grants: Grant[] = [
  { type: 'uses', key: 'luck', name: { en: 'Test luck' }, amount: 2, recharge: 'long' },
  { type: 'sense', sense: 'blindsight', range: 10, at: { from: 3 } },
  { type: 'gift', key: 'purse', name: { en: 'Test purse' }, xp: 10 },
];

/** The SRD with the Soldier background carrying the mechanics */
function contentWith(list: readonly Grant[]) {
  const sources = loadSrdSources().map((source) =>
    source.kind === 'background' && source.slug === 'soldier' && source.data && typeof source.data === 'object' ? { ...source, name: { en: 'Test background' }, data: { ...source.data, grants: list } } : source,
  );
  return createRulesContent(sources);
}

describe('background mechanics', () => {
  const soldier = loadSrdSources().find((source) => source.kind === 'background' && source.slug === 'soldier')!.data as Record<string, unknown>;

  it('parses grants and rejects broken ones', () => {
    expect(validateContentData('background', { ...soldier, grants }, ['en'])).toEqual([]);
    expect(validateContentData('background', { ...soldier, grants: [{ type: 'sense', sense: 'smell', range: 30 }] }, ['en'])).not.toEqual([]);
  });

  it('applies them within their level range and collects gifts', () => {
    const content = contentWith(grants);
    const build = fighterBuild();
    const sheet = deriveCharacterSheet(build, content);
    expect(sheet.traits?.uses.map((use) => use.max)).toEqual([2]);
    expect(sheet.traits?.senses.blindsight).toBeUndefined();
    expect(resolveBuild(build, content).gifts.map((gift) => gift.key)).toEqual(['background.grants.purse']);
    const higher = deriveCharacterSheet({ ...build, level: 3 }, content);
    expect(higher.traits?.senses.blindsight).toBe(10);
  });
});
