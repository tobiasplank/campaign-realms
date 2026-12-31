/**
 * Loads the DM-only links of world persons to an NPC sheet and a stat block
 * (questions 7 and 17). What shows and picks them stands in PersonLinks.tsx,
 * which only an opened person needs.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { reportFailure } from '../base/Later';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { SourceOption } from '../../lib/encounters/sources';
import { loadWorldSecrets, type OpenWorldSecret } from '../../lib/world';

export interface PersonLinkData {
  secrets: Map<string, OpenWorldSecret>;
  npcs: SourceOption[];
  statBlocks: SourceOption[];
  /** Name of an NPC or stat block, by `<source>:<ref>` */
  nameOf: (source: string, ref: string) => string | null;
  reload: () => Promise<void>;
}

/** DM roles only; `enabled` false skips loading */
export function usePersonLinks(campaignId: string, keys: CampaignKeys | null, identity: Identity, locale: string, enabled: boolean): PersonLinkData | null {
  const [secrets, setSecrets] = useState<Map<string, OpenWorldSecret> | null>(null);
  const [sources, setSources] = useState<{ npcs: SourceOption[]; statBlocks: SourceOption[] } | null>(null);

  const reload = useCallback(async () => {
    if (!keys) return;
    setSecrets(await loadWorldSecrets(campaignId, keys, identity));
  }, [campaignId, keys, identity]);

  useEffect(() => {
    if (!enabled || !keys) return;
    let active = true;
    // Only DM roles read the sources, so players never load the encounters' files (fix plan S8)
    const loadSources = async () => (await import('../../lib/encounters/sources')).loadEncounterSources(campaignId, keys, identity, [], locale);
    void Promise.all([loadWorldSecrets(campaignId, keys, identity), loadSources()])
      .then(([loaded, options]) => {
        if (!active) return;
        setSecrets(loaded);
        const byName = (a: SourceOption, b: SourceOption) => a.name.localeCompare(b.name, locale);
        setSources({ npcs: [...options.npcs].sort(byName), statBlocks: [...options.creatures.sort(byName), ...options.srd.sort(byName)] });
      })
      .catch((err: unknown) => {
        console.error('[world] Loading person links failed:', err);
        if (active) reportFailure(err, false);
      });
    return () => {
      active = false;
    };
  }, [enabled, campaignId, keys, identity, locale]);

  const names = useMemo(() => new Map([...(sources?.npcs ?? []), ...(sources?.statBlocks ?? [])].map((option) => [`${option.source}:${option.ref}`, option.name])), [sources]);
  if (!enabled || !secrets || !sources) return null;
  return { secrets, npcs: sources.npcs, statBlocks: sources.statBlocks, nameOf: (source, ref) => names.get(`${source}:${ref}`) ?? null, reload };
}
