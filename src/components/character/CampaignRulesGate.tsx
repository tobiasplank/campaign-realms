/**
 * Builds the rules content of a character (phase 10.5b): the SRD alone, or,
 * in a campaign, the SRD as the campaign changed it plus the content the DM
 * unlocked. Campaign content is decrypted here in the browser; when that
 * fails, the SRD alone is used and a notice says so.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterWizard';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { loadCampaignLibrary } from '../../lib/campaignContent/library';
import { characterContentSources } from '../../lib/campaignContent/characterContent';
import { createRulesContent, type ContentSource, type RulesContent } from '../../lib/rules/srd521/content';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { fetchMemberships, partiesOf } from '../../lib/campaign/parties';
import { onCampaignKeysChanged } from '../../lib/realtime/events';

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
      const [library, memberships] = await Promise.all([loadCampaignLibrary(campaignId, keys, identity), characterId ? fetchMemberships(campaignId) : []]);
      return { library, memberships };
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

  if (!content || state.kind !== 'ready') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  return (
    <>
      {state.failed && (
        <div className="mx-auto mb-4 max-w-3xl">
          <Alert tone="warning">{t.failed}</Alert>
        </div>
      )}
      {children(content)}
    </>
  );
}
