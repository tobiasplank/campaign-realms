/**
 * The character sheets an encounters page derives (initiative, Armor Class,
 * attacks). The ledgers of other members' characters are long, so DM pages
 * read them only when values depend on them (package S5 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-4).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import { loadCharacterSheets, type DerivedSheet } from '../../lib/encounters/initiative';
import type { ContentSource } from '../../lib/rules/srd521/content';

type Sheets = ReadonlyMap<string, DerivedSheet>;

export interface SheetsInput {
  campaignId: string;
  sources: ContentSource[];
  /** The reader's own characters in this campaign */
  ownRecords: CharacterRecord[];
  records: CampaignCharacterRecord[];
  isDm: boolean;
}

const NONE: Sheets = new Map();

/**
 * `complete`: the page shows or uses values that depend on what characters
 * carry. Until then other members' sheets come without their ledger, good
 * for levels only. `load` gives the complete sheets for one action.
 */
export function useCharacterSheets({ campaignId, sources, ownRecords, records, isDm }: SheetsInput, identity: Identity, keys: CampaignKeys | null, complete: boolean): { sheets: Sheets; load: () => Promise<Sheets> } {
  const [sheets, setSheets] = useState<Sheets>(NONE);
  const read = useMemo(() => {
    const started = new Map<'all' | 'own', Promise<Sheets>>();
    return (ledgers: 'all' | 'own'): Promise<Sheets> => {
      if (!keys) return Promise.resolve(NONE);
      const known = started.get(ledgers);
      if (known) return known;
      const loading = loadCharacterSheets({ campaignId, keys, identity, sources, own: ownRecords, shared: isDm ? records : [], ledgers });
      started.set(ledgers, loading);
      loading.catch(() => started.delete(ledgers));
      return loading;
    };
  }, [campaignId, sources, ownRecords, records, isDm, identity, keys]);
  useEffect(() => {
    let active = true;
    read(complete ? 'all' : 'own')
      .then((loaded) => active && setSheets(loaded))
      .catch((err: unknown) => console.error('[encounters] Reading the sheets failed:', err));
    return () => {
      active = false;
    };
  }, [read, complete]);
  const load = useCallback(() => read('all'), [read]);
  return { sheets, load };
}
