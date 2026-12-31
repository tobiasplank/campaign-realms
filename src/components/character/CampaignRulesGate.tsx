/**
 * Builds the rules content of a character (phase 10.5b): the SRD alone, or,
 * in a campaign, the SRD as the campaign changed it plus the content the DM
 * unlocked. Campaign content is decrypted here in the browser; when that
 * fails, the SRD alone is used and a notice says so. What DM roles allow on
 * the character's sheet comes along (`useAllowances`), so the sheet, its
 * review and the wizards check it alike.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterWizard';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { fetchCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import { loadCampaignLibrary } from '../../lib/campaignContent/library';
import { kindsOf } from '../../lib/campaignContent/registry';
import { loadAllowances } from '../../lib/characters/allowanceStore';
import { characterContentSources } from '../../lib/campaignContent/characterContent';
import { createRulesContent, type ContentSource, type RulesContent } from '../../lib/rules/srd521/content';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { fetchMemberships, partiesOf } from '../../lib/campaign/parties';
import { onCampaignKeysChanged } from '../../lib/realtime/events';
import { DisabledEntriesContext } from './disabledEntries';
import { ALLOWANCES_UNKNOWN, AllowancesContext, NOTHING_ALLOWED, type Allowances } from './useAllowances';

interface CampaignRulesGateProps {
  sources: ContentSource[];
  campaignId: string | null;
  /** The character the content is for; null while it is being created */
  characterId: string | null;
  /**
   * Parties whose unlocks count (the wizard: chosen or requested parties).
   * Without it, the character's accepted memberships count.
   */
  partyIds?: readonly string[];
  identity: Identity;
  dictionary: TranslationDictionary;
  children: (content: RulesContent) => ReactNode;
}

interface Loaded {
  library: Awaited<ReturnType<typeof loadCampaignLibrary>>;
  memberships: Awaited<ReturnType<typeof fetchMemberships>>;
  allowances: Allowances;
}

/** What DM roles allow on this sheet; a failure is kept apart from "nothing" */
async function allowancesOf(campaignId: string, characterId: string, keys: CampaignKeys, identity: Identity): Promise<Allowances> {
  try {
    const points = (await loadAllowances(campaignId, keys, identity))(characterId);
    return Array.isArray(points) ? { points, unknown: false } : { points: [], unknown: true, damaged: points === 'damaged' };
  } catch (err) {
    console.error('[characters] Loading what is allowed on the sheet failed:', err);
    return { points: [], unknown: true };
  }
}

type State = { kind: 'loading' } | { kind: 'ready'; loaded: Loaded | null; failed: boolean };

const GATE_TABLES = ['campaign_keys', 'campaign_content', 'campaign_party_members'] as const;

export default function CampaignRulesGate({ sources, campaignId, characterId, partyIds, identity, dictionary, children }: CampaignRulesGateProps) {
  const t = dictionary.characterWizard.campaignContent;
  const [state, setState] = useState<State>(campaignId ? { kind: 'loading' } : { kind: 'ready', loaded: null, failed: false });
  const [run, setRun] = useState(0);

  // New keys or changed campaign content (phase F3): load again in the
  // background. The children keep their state; only the content changes.
  useRealtime(campaignId, GATE_TABLES, () => setRun((count) => count + 1), { throttleMs: 2000 });
  useEffect(() => (campaignId ? onCampaignKeysChanged(campaignId, () => setRun((count) => count + 1)) : undefined), [campaignId]);

  useEffect(() => {
    if (!campaignId) {
      setState({ kind: 'ready', loaded: null, failed: false });
      return;
    }
    let active = true;
    if (run === 0) setState({ kind: 'loading' });
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      // Both take their kinds from this one request
      const rows = characterId ? fetchCampaignContent(campaignId, [...kindsOf(LIBRARY_CONTENT), 'sheet_allowance']) : null;
      const [library, memberships, allowances] = await Promise.all([
        loadCampaignLibrary(campaignId, keys, identity),
        characterId ? fetchMemberships(campaignId) : [],
        characterId ? allowancesOf(campaignId, characterId, keys, identity) : NOTHING_ALLOWED,
        rows,
      ]);
      return { library, memberships, allowances };
    })()
      .then((loaded) => active && setState({ kind: 'ready', loaded, failed: false }))
      .catch((err) => {
        console.error('[characters] Loading the campaign content failed:', err);
        // Content that is there stays: without it, picks from the campaign would count as unknown
        if (active) setState((before) => (before.kind === 'ready' && before.loaded ? before : { kind: 'ready', loaded: null, failed: true }));
      });
    return () => {
      active = false;
    };
  }, [campaignId, characterId, identity, run]);

  // Party choices change the options without loading the library again
  const partyKey = partyIds ? [...partyIds].sort().join(',') : null;
  const content = useMemo(() => {
    if (state.kind !== 'ready') return null;
    if (!state.loaded) return createRulesContent(sources);
    const { library, memberships } = state.loaded;
    const revisions = new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]));
    // Unlocks for a party count once the DM accepted the membership
    const parties = partyKey !== null ? (partyKey ? partyKey.split(',') : []) : characterId ? partiesOf(characterId, memberships, true) : [];
    return createRulesContent(characterContentSources(sources, library.ruleset.manifest, library.entries, revisions, { characterId, partyIds: parties }));
  }, [state, sources, characterId, partyKey]);

  const excluded = state.kind === 'ready' ? state.loaded?.library.ruleset.manifest.excluded : undefined;
  const disabled = useMemo(() => new Set(excluded), [excluded]);

  if (!content || state.kind !== 'ready') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  return (
    <AllowancesContext.Provider value={state.loaded?.allowances ?? (state.failed ? ALLOWANCES_UNKNOWN : NOTHING_ALLOWED)}>
      {state.failed && (
        <div className="mx-auto mb-4 max-w-3xl">
          <Alert tone="warning">{t.failed}</Alert>
        </div>
      )}
      <DisabledEntriesContext.Provider value={disabled}>{children(content)}</DisabledEntriesContext.Provider>
    </AllowancesContext.Provider>
  );
}
