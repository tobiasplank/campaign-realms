/**
 * The sheets of a fight page as the characters stand there now (feedback of
 * 2026-12-29): own ones follow their play state and inventory at once, the
 * others follow, for DM roles, when their play state was stored anew. Works
 * in the background, shows nothing.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { loadCharacterSheets, type DerivedSheet } from '../../lib/encounters/initiative';
import { renewedSheet, rewear } from '../../lib/encounters/wornSheets';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { SheetsInput } from './useCharacterSheets';

type Sheets = ReadonlyMap<string, DerivedSheet>;

/** Trades change holdings, too, once both sides agreed */
const TABLES = ['campaign_inventory_entries', 'campaign_trades'] as const;

interface WornSheetsProps extends SheetsInput {
  identity: Identity;
  keys: CampaignKeys;
  /** The sheets as last derived in full */
  base: Sheets;
  /** They count what others carry */
  complete: boolean;
  onWorn: (base: Sheets, worn: Sheets) => void;
}

export default function WornSheets({ campaignId, sources, ownRecords, records, isDm, plays, ownPlay, identity, keys, base, complete, onWorn }: WornSheetsProps) {
  // Sheets derived again since, each for the record it came from: a changed record brings a new base
  const [renewed, setRenewed] = useState<ReadonlyMap<string, { record: object; derived: DerivedSheet }>>(new Map());
  const recordOf = useMemo(() => new Map<string, object>([...records, ...ownRecords].map((record) => [record.id, record])), [records, ownRecords]);
  const own = useMemo(() => new Set(ownRecords.map((record) => record.id)), [ownRecords]);
  const keep = useCallback((record: { id: string }, derived: DerivedSheet) => setRenewed((now) => new Map(now).set(record.id, { record, derived })), []);

  useRealtime(campaignId, TABLES, () => {
    loadCharacterSheets({ campaignId, keys, identity, sources, own: ownRecords, shared: [], ledgers: 'own' })
      .then((loaded) => ownRecords.forEach((record) => loaded.has(record.id) && keep(record, loaded.get(record.id)!)))
      .catch((err: unknown) => console.error('[encounters] Reading the inventory again failed:', err));
  }, { throttleMs: 3000, enabled: ownRecords.length > 0 });

  const current = useCallback(
    (id: string, derived: DerivedSheet): DerivedSheet => {
      const newer = renewed.get(id);
      return newer && newer.record === recordOf.get(id) ? newer.derived : derived;
    },
    [renewed, recordOf],
  );

  // What others wear: one look per stored play state, and the inventory only when something was put on or off
  const seen = useRef(new Map<string, number>());
  useEffect(() => {
    if (!isDm || !complete) return;
    for (const record of records) {
      const held = base.get(record.id);
      const revision = plays.get(record.id) ?? 0;
      const before = seen.current.get(record.id) ?? record.sections.state?.envelope.revision ?? 0;
      if (!held || own.has(record.id) || revision <= before) continue;
      seen.current.set(record.id, revision);
      renewedSheet({ campaignId, keys, identity, sources }, record, current(record.id, held))
        .then((derived) => derived && seen.current.get(record.id) === revision && keep(record, derived))
        .catch((err: unknown) => {
          console.error('[encounters] Reading what a character wears failed:', err);
          // Tried again with its next change
          seen.current.set(record.id, before);
        });
    }
  }, [isDm, keys, complete, records, own, base, plays, campaignId, identity, sources, current, keep]);

  /** Own sheets worn anew, kept while neither the sheet nor what is worn changes */
  const worn = useRef(new Map<string, { from: DerivedSheet; result: DerivedSheet }>());
  const last = useRef<Sheets>(base);
  useEffect(() => {
    const next = new Map(
      [...base].map(([id, derived]) => {
        const from = current(id, derived);
        const play = ownPlay.get(id)?.state;
        if (!play) return [id, from];
        const known = worn.current.get(id);
        const result = rewear(known?.from === from ? known.result : from, play);
        worn.current.set(id, { from, result });
        return [id, result];
      }),
    );
    // Hit points and slots change nothing here: the same map, so nothing is worked out again
    if (next.size !== last.current.size || [...next].some(([id, derived]) => last.current.get(id) !== derived)) last.current = next;
    onWorn(base, last.current);
  }, [base, current, ownPlay, onWorn]);
  return null;
}
