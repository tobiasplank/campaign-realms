/**
 * Stat block facts of opponents for loot and XP (encounter overhaul, phase
 * E2): XP (the stat block's, else its challenge rating's), challenge
 * rating, creature type and gear as items. Gear comes from the structured
 * `gear` references when a stat block has them (campaign creatures), else
 * from the printed English gear line.
 */
import { findMonster, loadStatBlock } from '../companions/creatures';
import type { MonsterData } from '../srd/schema';
import { statBlockXp } from './difficulty';
import { gearItems } from './gear';
import type { OpponentFacts } from './reward';

/** For XP and creature types alone, which need no items: the facts then name no printed gear */
export const NO_GEAR: ReadonlySet<string> = new Set();

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Facts of a stat block; `srdItems` are the slugs of the SRD items the campaign has */
export function factsOf(data: Partial<MonsterData>, srdItems: ReadonlySet<string>): OpponentFacts {
  const refs = (data.gear ?? []).flatMap((value) => (SLUG.test(value) ? [`srd:item:${value}`] : value.startsWith('campaign:') ? [value] : []));
  const counted = new Map<string, number>();
  for (const ref of refs) counted.set(ref, (counted.get(ref) ?? 0) + 1);
  const printed = data.details?.gear?.en;
  return {
    xp: statBlockXp(data),
    creatureType: typeof data.creatureType === 'string' ? data.creatureType : null,
    gear: counted.size > 0 ? [...counted].map(([ref, quantity]) => ({ ref, quantity })) : printed ? gearItems(printed, srdItems).lines : [],
  };
}

/**
 * Facts for `srd:<slug>` and `creature:<id>` sources: SRD stat blocks come
 * from the file the browser keeps, campaign creatures from `creatures`.
 */
export async function loadOpponentFacts(
  sources: Iterable<string>,
  creatures: ReadonlyMap<string, Partial<MonsterData>>,
  srdItems: ReadonlySet<string>,
): Promise<Map<string, OpponentFacts>> {
  const found = new Map<string, OpponentFacts>();
  await Promise.all(
    [...new Set(sources)].map(async (source) => {
      if (source.startsWith('srd:')) {
        const block = await loadStatBlock(source.slice(4));
        if (block) found.set(source, factsOf(block.data, srdItems));
      } else if (source.startsWith('creature:')) {
        const data = creatures.get(source.slice('creature:'.length));
        if (data) found.set(source, factsOf(data, srdItems));
      }
    }),
  );
  return found;
}

/** Only the XP of the same sources, from the list of monsters instead of their stat blocks */
export async function loadOpponentXp(sources: Iterable<string>, creatures: ReadonlyMap<string, Partial<MonsterData>>): Promise<Map<string, { xp: number }>> {
  const found = new Map<string, { xp: number }>();
  for (const source of new Set(sources)) {
    const known = source.startsWith('srd:') ? await findMonster(source.slice(4)) : source.startsWith('creature:') ? creatures.get(source.slice('creature:'.length)) : undefined;
    if (known) found.set(source, { xp: statBlockXp(known) });
  }
  return found;
}
