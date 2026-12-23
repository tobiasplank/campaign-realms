/**
 * DM content area of a campaign (plan section 7.5, phase 10.3): the
 * effective content (SRD plus own content and variants) with filters,
 * notes, and removing and restoring SRD entries.
 *
 * Everything is decrypted in the browser after the identity is unlocked;
 * the server only stores ciphertext and the ruleset manifest's envelope.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { withSrdNames } from '../base/withRules';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import Button from '../base/Button';
import SegmentedControl from '../base/SegmentedControl';
import IdentityGate from '../identity/IdentityGate';
import HomebrewPacks from './HomebrewPacks';
import LibraryTab from './LibraryTab';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { LibraryError, loadCampaignLibrary, updateRulesetManifest, type CampaignLibrary } from '../../lib/campaignContent/library';
import { resolveCampaignContent, type SrdIndexEntry } from '../../lib/campaignContent/resolve';
import type { RulesetManifest } from '../../lib/campaignContent/payload';
import type { ContentWorkspace } from './workspace';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { onCampaignKeysChanged } from '../../lib/realtime/events';

// Loaded when they are shown (fix plan S8)
const NotesTab = later(() => import('./NotesTab'), { spinner: true });
const RemovedTab = later(() => import('./RemovedTab'), { spinner: true });

interface ContentManagerProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  publicId: string;
  srd: SrdIndexEntry[];
}

type Tab = 'library' | 'notes' | 'removed';

type LoadState = { kind: 'loading' } | { kind: 'failed'; reason: 'load' | 'ruleset' } | { kind: 'ready'; workspace: Omit<ContentWorkspace, 'library' | 'setLibrary' | 'changeManifest'>; library: CampaignLibrary };

const CONTENT_TABLES = ['campaign_content'] as const;

function Manager({ lang, campaignId, publicId, srd, identity }: Omit<ContentManagerProps, 'userId'> & { identity: Identity }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.contentManager;
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [tab, setTab] = useState<Tab>('library');

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState({ kind: 'loading' });
    try {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const library = await loadCampaignLibrary(campaignId, keys, identity);
      setState({ kind: 'ready', workspace: { campaignId, publicId, keys, identity, locale: lang, dictionary }, library });
    } catch (err) {
      console.error('[content] Loading the campaign content failed:', err);
      // A failed background reload keeps what is on screen.
      if (!quiet) setState({ kind: 'failed', reason: err instanceof LibraryError ? 'ruleset' : 'load' });
    }
  }, [campaignId, publicId, identity, lang, dictionary]);

  useEffect(() => {
    void load();
  }, [load]);

  // Other DM roles add, edit or remove content (phase F3).
  useRealtime(campaignId, CONTENT_TABLES, () => void load(true), { throttleMs: 2000 });
  useEffect(() => onCampaignKeysChanged(campaignId, () => void load(true)), [campaignId, load]);

  const setLibrary = useCallback((change: (library: CampaignLibrary) => CampaignLibrary) => {
    setState((current) => (current.kind === 'ready' ? { ...current, library: change(current.library) } : current));
  }, []);

  const library = state.kind === 'ready' ? state.library : null;
  const resolved = useMemo(
    () => (library ? resolveCampaignContent(srd, library.ruleset.manifest, library.entries) : null),
    [srd, library],
  );

  if (state.kind === 'loading') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div className="space-y-3">
        <Alert tone="danger">{state.reason === 'ruleset' ? t.rulesetUnreadable : t.loadFailed}</Alert>
        <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={() => void load()}>
          {t.retry}
        </Button>
      </div>
    );
  }
  if (!library || !resolved) return null;

  const { keys } = state.workspace;
  const changeManifest = async (change: (manifest: RulesetManifest) => RulesetManifest) => {
    const ruleset = await updateRulesetManifest(campaignId, keys, identity, library.ruleset, change);
    setLibrary((current) => ({ ...current, ruleset }));
  };
  const workspace: ContentWorkspace = { ...state.workspace, library, setLibrary, changeManifest };

  return (
    <div className="space-y-5">
      {library.unreadable.length > 0 && <Alert tone="warning">{formatMessage(t.unreadable, { count: library.unreadable.length })}</Alert>}
      {library.rollbacks.length > 0 && <Alert tone="warning">{formatMessage(t.rollback, { count: library.rollbacks.length })}</Alert>}
      {resolved.missingOverrides.length > 0 && <Alert tone="info">{formatMessage(t.missingOverrides, { count: resolved.missingOverrides.length })}</Alert>}

      <SegmentedControl<Tab>
        label={t.tabsLabel}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'library', label: formatMessage(t.tabs.library, { count: resolved.entries.length }) },
          { value: 'notes', label: formatMessage(t.tabs.notes, { count: library.notes.length }) },
          { value: 'removed', label: formatMessage(t.tabs.removed, { count: resolved.removed.length }) },
        ]}
      />

      {tab === 'library' && <HomebrewPacks workspace={workspace} onAdded={() => void load(true)} />}
      {tab === 'library' && <LibraryTab workspace={workspace} entries={resolved.entries} />}
      {tab === 'notes' && <NotesTab workspace={workspace} />}
      {tab === 'removed' && <RemovedTab workspace={workspace} removed={resolved.removed} />}
    </div>
  );
}

function ContentManager(props: ContentManagerProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Manager lang={props.lang} campaignId={props.campaignId} publicId={props.publicId} srd={props.srd} identity={identity} />}
    </IdentityGate>
  );
}

export default withSrdNames(ContentManager);
