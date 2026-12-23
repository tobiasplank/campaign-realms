/**
 * Names of the SRD creatures companions name, in the reader's language,
 * from the monster list (loaded once per page, only when needed).
 */
import { useEffect, useState } from 'react';
import { loadMonsterIndex, type MonsterIndexEntry } from '../../../lib/companions/creatures';
import { creatureSlug, type Companion } from '../../../lib/rules/srd521/companions';
import { localize } from '../../../lib/srd/content';

export function useMonsterIndex(enabled: boolean): MonsterIndexEntry[] | null {
  const [index, setIndex] = useState<MonsterIndexEntry[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadMonsterIndex().then((list) => active && setIndex(list));
    return () => {
      active = false;
    };
  }, [enabled]);
  return index;
}

/** Display name of a companion's creature (`srd:monster:<slug>`); the slug until the list is loaded */
export function useCreatureNames(enabled: boolean, lang: string): (creature: string) => string {
  const index = useMonsterIndex(enabled);
  return (creature) => {
    const slug = creatureSlug(creature) ?? creature;
    const entry = index?.find((candidate) => candidate.slug === slug);
    return entry ? localize(entry.name, lang, ['en']) : slug;
  };
}

/** Names of a companion and its creature in every language, for the sheet search */
export function companionSearchNames(companion: Companion, index: readonly MonsterIndexEntry[] | null): string[] {
  const slug = creatureSlug(companion.creature);
  const entry = index?.find((candidate) => candidate.slug === slug);
  return [companion.name, ...(entry ? Object.values(entry.name) : [])];
}
