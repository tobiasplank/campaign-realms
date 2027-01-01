/**
 * DM content area of a campaign (plan section 7.5, phase 10.3): the
 * effective content (SRD plus own content and variants) with filters,
 * notes, and removing and restoring SRD entries. Look: plan
 * 20261230_plan_redesign_foundation.md, stage 10.
 *
 * Everything is decrypted in the browser after the identity is unlocked;
 * the server only stores ciphertext and the ruleset manifest's envelope.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { withSrdNames } from '../base/withRules';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import { PlaceholderRows } from '../base/Placeholder';
import Tabs, { tabPanelProps } from '../base/Tabs';
import IdentityGate from '../identity/IdentityGate';
import LibraryTab from './LibraryTab';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/library.css';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { entryOf } from '../../lib/campaignContent/entryAddress';
import { LibraryError, loadCampaignLibrary, updateRulesetManifest, type CampaignLibrary } from '../../lib/campaignContent/library';
import { resolveCampaignContent, type SrdIndexEntry } from '../../lib/campaignContent/resolve';
import type { RulesetManifest } from '../../lib/campaignContent/payload';
import type { ContentWorkspace } from './workspace';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { onCampaignKeysChanged } from '../../lib/realtime/events';
import FormerNote from '../campaign/former/FormerNote';

// Loaded when they are shown (fix plan S8)
const NotesTab = later(() => import('./NotesTab'), { spinner: true });
const NewContent = later(() => import('./NewContent'));
const DisabledTab = later(() => import('./DisabledTab'), { spinner: true });

interface ContentManagerProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  publicId: string;
  srd: SrdIndexEntry[];
}

type Tab = 'library' | 'notes' | 'disabled';

type LoadState = { kind: 'loading' } | { kind: 'failed'; reason: 'load' | 'ruleset' } | { kind: 'ready'; workspace: Omit<ContentWorkspace, 'library' | 'setLibrary' | 'changeManifest'>; library: CampaignLibrary };

const CONTENT_TABLES = ['campaign_content'] as const;

function Manager({ lang, campaignId, publicId, srd, identity }: Omit<ContentManagerProps, 'userId'> & { identity: Identity }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.contentManager;
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  /** The entry a link asks for, open until another tab is chosen; a note stands in its own tab */
  const [wanted, setWanted] = useState(() => entryOf(window.location.search));
  const [chosenTab, setTab] = useState<Tab | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState({ kind: 'loading' });
    try {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const library = await loadCampaignLibrary(campaignId, keys, identity, { toRead: true });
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
      <div role="status">
        <span className="sr-only">{t.loading}</span>
        <PlaceholderRows count={8} className="h-14" />
      </div>
    );
  }
  if (state.kind === 'failed') {
    return (
      <Alert
        tone="danger"
        action={
          <Button size="sm" onClick={() => void load()}>
            {t.retry}
          </Button>
        }
      >
        {state.reason === 'ruleset' ? t.rulesetUnreadable : t.loadFailed}
      </Alert>
    );
  }
  if (!library || !resolved) return null;

  const { keys } = state.workspace;
  const changeManifest = async (change: (manifest: RulesetManifest) => RulesetManifest) => {
    const ruleset = await updateRulesetManifest(campaignId, keys, identity, library.ruleset, change);
    setLibrary((current) => ({ ...current, ruleset }));
  };
  const workspace: ContentWorkspace = { ...state.workspace, library, setLibrary, changeManifest };

  const tab = chosenTab ?? (library.notes.some((note) => note.id === wanted) ? 'notes' : resolved.disabled.some((entry) => entry.contentId !== undefined && entry.contentId === wanted) ? 'disabled' : 'library');
  const tabs = (
    <Tabs<Tab>
      idPrefix="content"
      label={t.tabsLabel}
      value={tab}
      onChange={(next) => {
        setTab(next);
        setWanted(null);
      }}
      tabs={[
        { id: 'library', label: t.tabs.library },
        { id: 'notes', label: t.tabs.notes },
        { id: 'disabled', label: t.tabs.disabled },
      ]}
    />
  );

  return (
    <div className="space-y-5">
      <FormerNote rows={[library.ruleset.handle]} isDm />
      {library.unreadable.length > 0 && <Alert tone="warning">{formatMessage(t.unreadable, { count: library.unreadable.length })}</Alert>}
      {library.rollbacks.length > 0 && <Alert tone="warning">{formatMessage(t.rollback, { count: library.rollbacks.length })}</Alert>}
      {resolved.missingOverrides.length > 0 && <Alert tone="info">{formatMessage(t.missingOverrides, { count: resolved.missingOverrides.length })}</Alert>}

      {tab === 'library' ? (
        <LibraryTab workspace={workspace} wanted={wanted} entries={resolved.entries} tabs={tabs} onCreate={() => setCreating(true)} />
      ) : (
        <div className="realm-library-page">
          {tabs}
          <div {...tabPanelProps('content', tab, true)} className="realm-library-page__panel">
            {tab === 'notes' ? <NotesTab workspace={workspace} wanted={wanted} /> : <DisabledTab workspace={workspace} entries={resolved.disabled} />}
          </div>
        </div>
      )}
      {creating && <NewContent workspace={workspace} onAdded={() => void load(true)} onClose={() => setCreating(false)} />}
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
