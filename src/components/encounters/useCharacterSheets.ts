/**
 * The character sheets an encounters page derives (initiative, Armor Class,
 * attacks). The ledgers of other members' characters are long, so DM pages
 * read them only when values depend on them (package S5 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-4). The code that
 * derives them is a file of its own, asked for as soon as the page stands;
 * when it can't be had the page says so.
 */
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import type { ContentSource } from '../../lib/rules/srd521/content';
import type { OwnPlay } from './CharacterLink';
import { codeFile, CodeFileError } from '../../lib/ui/codeFile';
import { later, reportFailure } from '../base/Later';

/** Works in the background, never the first a page needs ([ARCH-6]) */
const WornSheets = later(() => import('./WornSheets'));

type Sheets = ReadonlyMap<string, DerivedSheet>;

export interface SheetsInput {
  campaignId: string;
  sources: ContentSource[];
  /** The reader's own characters in this campaign */
  ownRecords: CharacterRecord[];
  records: CampaignCharacterRecord[];
  isDm: boolean;
  /** DM roles: revisions of the characters' play states as the server holds them now */
  plays: ReadonlyMap<string, number>;
  /** Play states of the reader's own characters, from their links */
  ownPlay: ReadonlyMap<string, OwnPlay>;
}

const NONE: Sheets = new Map();
const deriving = () => codeFile(() => import('../../lib/encounters/initiative'));

/**
 * `complete`: the page shows or uses values that depend on what characters
 * carry. Until then other members' sheets come without their ledger, good
 * for levels only. `load` gives the complete sheets for one action.
 * `watch` belongs into the page: it keeps the sheets at what everyone wears now.
 */
export function useCharacterSheets(input: SheetsInput, identity: Identity, keys: CampaignKeys | null, complete: boolean): { sheets: Sheets; load: () => Promise<Sheets>; watch: ReactNode } {
  const { campaignId, sources, ownRecords, records, isDm } = input;
  const [base, setSheets] = useState<Sheets>(NONE);
  // Derived again since, for the sheets they came from (WornSheets.tsx)
  const [worn, setWorn] = useState<{ base: Sheets; sheets: Sheets } | null>(null);
  const onWorn = useCallback((from: Sheets, now: Sheets) => setWorn((held) => (held?.base === from && held.sheets === now ? held : { base: from, sheets: now })), []);
  const read = useMemo(() => {
    const started = new Map<'all' | 'own', Promise<Sheets>>();
    return (ledgers: 'all' | 'own'): Promise<Sheets> => {
      if (!keys) return Promise.resolve(NONE);
      const known = started.get(ledgers);
      if (known) return known;
      const loading = deriving().then(({ loadCharacterSheets }) => loadCharacterSheets({ campaignId, keys, identity, sources, own: ownRecords, shared: isDm ? records : [], ledgers }));
      started.set(ledgers, loading);
      loading.catch(() => started.delete(ledgers));
      return loading;
    };
  }, [campaignId, sources, ownRecords, records, isDm, identity, keys]);
  // Together with the keys, not after them; whoever reads the sheets hears of a failure
  useEffect(() => void deriving().catch(() => undefined), []);
  const told = useRef(false);
  useEffect(() => {
    let active = true;
    read(complete ? 'all' : 'own')
      .then((loaded) => active && setSheets(loaded))
      .catch((err: unknown) => {
        if (!(err instanceof CodeFileError)) return console.error('[encounters] Reading the sheets failed:', err);
        // Without it nobody has attacks or initiative, and only loading the page again helps
        if (!active || told.current) return;
        told.current = true;
        reportFailure(err, false);
      });
    return () => {
      active = false;
    };
  }, [read, complete]);
  const load = useCallback(async () => {
    const loaded = await read('all');
    return worn?.base === loaded ? worn.sheets : loaded;
  }, [read, worn]);
  const watch = keys && base !== NONE ? createElement(WornSheets, { ...input, identity, keys, base, complete, onWorn }) : null;
  return { sheets: worn?.base === base ? worn.sheets : base, load, watch };
}
