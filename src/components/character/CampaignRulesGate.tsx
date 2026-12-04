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
  identity: Identity;
  dictionary: TranslationDictionary;
  children: (content: RulesContent) => ReactNode;
}

type State = { kind: 'loading' } | { kind: 'ready'; sources: ContentSource[]; failed: boolean };

const GATE_TABLES = ['campaign_keys', 'campaign_content', 'campaign_party_members'] as const;

export default function CampaignRulesGate({ sources, campaignId, characterId, identity, dictionary, children }: CampaignRulesGateProps) {
  const t = dictionary.characterWizard.campaignContent;
  const [state, setState] = useState<State>(campaignId ? { kind: 'loading' } : { kind: 'ready', sources, failed: false });
  const [run, setRun] = useState(0);

  // New keys or changed campaign content (phase F3): load again in the
  // background. The children keep their state; only the content changes.
  useRealtime(campaignId, GATE_TABLES, () => setRun((count) => count + 1), { throttleMs: 2000 });
  useEffect(() => (campaignId ? onCampaignKeysChanged(campaignId, () => setRun((count) => count + 1)) : undefined), [campaignId]);

  useEffect(() => {
    if (!campaignId) {
      setState({ kind: 'ready', sources, failed: false });
      return;
    }
    let active = true;
    if (run === 0) setState({ kind: 'loading' });
    (async () => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [library, memberships] = await Promise.all([loadCampaignLibrary(campaignId, keys, identity), characterId ? fetchMemberships(campaignId) : []]);
      const revisions = new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]));
      // Unlocks for a party count once the DM accepted the membership
      const partyIds = characterId ? partiesOf(characterId, memberships, true) : [];
      return characterContentSources(sources, library.ruleset.manifest, library.entries, revisions, { characterId, partyIds });
    })()
      .then((next) => active && setState({ kind: 'ready', sources: next, failed: false }))
      .catch((err) => {
        console.error('[characters] Loading the campaign content failed:', err);
        if (active) setState({ kind: 'ready', sources, failed: true });
      });
    return () => {
      active = false;
    };
  }, [sources, campaignId, characterId, identity, run]);

  const content = useMemo(() => (state.kind === 'ready' ? createRulesContent(state.sources) : null), [state]);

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
