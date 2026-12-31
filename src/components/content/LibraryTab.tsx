/**
 * Library tab of the DM content area: the effective content of the
 * campaign with search and filters. SRD entries can be removed from the
 * campaign, variants reset to their original, own content deleted.
 */
import { useMemo, useState } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import ConfirmButton from '../base/ConfirmButton';
import DetailDrawer from '../base/DetailDrawer';
import Tag from '../base/Tag';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import UnlockEditor, { useUnlockTargets } from './UnlockEditor';
import EntryDetail from './EntryDetail';
import AiTag from '../campaign/assistant/AiTag';
import { setEditTarget } from './wizard/handoff';
import { formatChallengeRating } from './statBlockLines';
import type { ContentWorkspace } from './workspace';
import { searchable } from '../../lib/ui/searchable';
import { formatMessage } from '../../lib/ui/format';
import { localize } from '../../lib/srd/content';
import { deleteCampaignContent, saveCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import { keepAiMark } from '../../lib/campaignContent/aiMark';
import { WIZARD_KINDS, type WizardKind } from '../../lib/campaignContent/drafts';
import { contentDependencies, isCharacterOptionKind, setCharacterOption } from '../../lib/campaignContent/characterContent';
import { reconcileUnlocks } from '../../lib/campaignContent/unlocks';
import { loadCampaignLibrary, saveWithRetry } from '../../lib/campaignContent/library';
import { showToast } from '../../lib/ui/toast';
import type { CharacterOptionRule } from '../../lib/campaignContent/payload';
import { excludeSrdEntries, forgetContent, LIBRARY_KINDS, type LibraryKind, type ResolvedEntry, type ResolvedSource } from '../../lib/campaignContent/resolve';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/content';
import '../../i18n/parts/library';

// Loaded when they are shown (fix plan S8)
const EntryPicture = later(() => import('./EntryPicture'));
const HistoryPanel = later(() => import('./HistoryPanel'), { spinner: true });

const PAGE_SIZE = 50;

type SourceFilter = 'all' | ResolvedSource;

interface LibraryTabProps {
  workspace: ContentWorkspace;
  entries: ResolvedEntry[];
}

const SOURCE_VARIANT = { srd: 'neutral', campaign: 'primary', variant: 'gold' } as const;

const CREATE_ICONS: Record<WizardKind, IconName> = {
  commoner: 'user',
  creature: 'skull',
  spell: 'wand',
  item: 'package',
  class: 'swords',
  subclass: 'layers',
  species: 'trees',
  background: 'scroll-text',
  feat: 'sparkles',
  language: 'languages',
};

/** Wizard kind that edits a library kind (monsters are campaign creatures) */
const wizardKindOf = (kind: LibraryKind): WizardKind => (kind === 'monster' ? 'creature' : kind);

export default function LibraryTab({ workspace, entries }: LibraryTabProps) {
  const { dictionary, locale, library } = workspace;
  const t = dictionary.contentManager;
  const rules = dictionary.rules;
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<LibraryKind | null>(null);
  const [source, setSource] = useState<SourceFilter>('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const name = (entry: ResolvedEntry) => localize(entry.name, locale, ['en']);

  const counts = useMemo(() => {
    const result = new Map<LibraryKind, number>();
    for (const entry of entries) result.set(entry.kind, (result.get(entry.kind) ?? 0) + 1);
    return result;
  }, [entries]);

  const filtered = useMemo(() => {
    const needle = searchable(query.trim());
    return entries
      .filter((entry) => (kind ? entry.kind === kind : true))
      .filter((entry) => (source === 'all' ? true : entry.source === source))
      .filter((entry) => !needle || Object.values(entry.name).some((value) => searchable(value).includes(needle)))
      .sort((a, b) => collator.compare(localize(a.name, locale, ['en']), localize(b.name, locale, ['en'])));
  }, [entries, kind, source, query, collator, locale]);

  const facts = (entry: ResolvedEntry): string => {
    const parts: string[] = [];
    if (entry.facts.level !== undefined) parts.push(entry.facts.level === 0 ? rules.cantrip : formatMessage(rules.spellLevel, { level: entry.facts.level }));
    if (entry.facts.school) parts.push(rules.spellSchools[entry.facts.school as keyof typeof rules.spellSchools] ?? entry.facts.school);
    if (entry.facts.challengeRating !== undefined) parts.push(formatMessage(t.challengeRating, { cr: formatChallengeRating(entry.facts.challengeRating) }));
    return parts.join(' · ');
  };

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError(false);
    try {
      await action();
    } catch (err) {
      console.error('[content] Action failed:', err);
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  const removeSrd = (entry: ResolvedEntry) =>
    run(entry.key, async () => {
      if (entry.srdKey) await workspace.changeManifest((manifest) => excludeSrdEntries(manifest, [entry.srdKey as string]));
    });

  // The manifest forgets the row first: if deleting fails, the row shows up again as own content.
  // A commoner loses its DM part first, so a failure never leaves the DM part without its profile.
  const deleteEntry = (entry: ResolvedEntry) =>
    run(entry.key, async () => {
      const id = entry.contentId;
      if (!id) return;
      const ids = [...(entry.gmContentId ? [entry.gmContentId] : []), id];
      await workspace.changeManifest((manifest) => ids.reduce(forgetContent, manifest));
      for (const rowId of ids) {
        await deleteCampaignContent(workspace.campaignId, rowId);
        workspace.setLibrary((current) => ({ ...current, entries: current.entries.filter((row) => row.id !== rowId) }));
      }
    });

  // DM roles take back the assistant's mark once they made the entry their own; the unlock stays as it is
  const removeAi = async (contentId: string) => {
    const row = library.entries.find((candidate) => candidate.id === contentId);
    if (!row) return false;
    const payload = keepAiMark({ ...row.payload, ai: false }, null);
    const handle = await saveWithRetry(() =>
      saveCampaignContent(LIBRARY_CONTENT, { campaignId: workspace.campaignId, kind: row.kind, visibility: row.handle.visibility, payload, previous: row.handle }, workspace.keys, workspace.identity),
    );
    workspace.setLibrary((current) => ({
      ...current,
      entries: current.entries.map((candidate) => (candidate.id === contentId ? { ...candidate, payload, handle, updatedAt: new Date().toISOString() } : candidate)),
    }));
  };
  const aiOf = (entry: ResolvedEntry) => (entry.contentId ? library.entries.find((row) => row.id === entry.contentId)?.payload.ai : undefined);

  const unlocked = library.ruleset.manifest.characterOptions;
  const targets = useUnlockTargets(workspace.campaignId, workspace.keys, workspace.identity, locale, dictionary.characters.card.unnamed);
  // Unlocking also unlocks the campaign content the entry needs with the same rule;
  // then the content is encrypted for the players in scope (phase 10b).
  const setUnlockRule = (entry: ResolvedEntry, rule: CharacterOptionRule | null) =>
    run(entry.key, async () => {
      const id = entry.contentId;
      const row = id ? library.entries.find((candidate) => candidate.id === id) : undefined;
      if (!id || !row) return;
      const needed = rule ? contentDependencies(row).filter((dependency) => library.entries.some((candidate) => candidate.id === dependency)) : [];
      await workspace.changeManifest((manifest) => setCharacterOption(manifest, [id, ...needed], rule));
      await reconcileUnlocks(workspace.campaignId, workspace.keys, workspace.identity);
      const fresh = await loadCampaignLibrary(workspace.campaignId, workspace.keys, workspace.identity);
      workspace.setLibrary(() => fresh);
      showToast(t.unlockScope.saved);
    });

  const base = `/campaigns/${workspace.publicId}/content`;
  const edit = (contentId: string) => {
    setEditTarget({ campaignId: workspace.campaignId, contentId });
    window.location.assign(`${base}/edit`);
  };
  const templateHref = (kind: LibraryKind, slug: string, variant: boolean) =>
    `${base}/new?kind=${wizardKindOf(kind)}&template=${encodeURIComponent(slug)}${variant ? '&variant=1' : ''}`;

  const kindOptions = LIBRARY_KINDS.filter((value) => counts.has(value));
  const shown = filtered.slice(0, limit);

  // The open entry's description and actions sit in the detail drawer, so the list keeps its place ([UI-2])
  const openEntry = open ? filtered.find((entry) => entry.key === open) : undefined;
  const detailOf = (entry: ResolvedEntry) => {
    const payload = entry.contentId ? library.entries.find((row) => row.id === entry.contentId)?.payload : undefined;
    const gmPayload = entry.gmContentId ? library.entries.find((row) => row.id === entry.gmContentId)?.payload : undefined;
    const slug = entry.source === 'srd' ? entry.srdKey?.split(':')[2] : undefined;
    return (
      <div className="space-y-4">
        {entry.contentId && payload?.ai && <AiTag lang={locale} marked={payload.ai} onRemove={() => removeAi(entry.contentId as string)} />}
        <EntryDetail entry={entry} payload={payload} gmPayload={gmPayload} locale={locale} dictionary={dictionary} library={library} />
        {entry.source === 'campaign' && entry.contentId && isCharacterOptionKind(entry.kind) && (
          <div className="border-t border-line-subtle pt-3">
            <UnlockEditor
              key={`${entry.contentId}:${JSON.stringify(unlocked[entry.contentId] ?? null)}`}
              rule={unlocked[entry.contentId]}
              targets={targets}
              locale={locale}
              busy={busy === entry.key}
              labels={t.unlockScope}
              onSave={(rule) => void setUnlockRule(entry, rule)}
            />
          </div>
        )}
        {entry.contentId && history === entry.contentId && payload && (() => {
          const row = library.entries.find((candidate) => candidate.id === entry.contentId);
          return row ? (
            <HistoryPanel
              campaignId={workspace.campaignId}
              handle={row.handle}
              current={row.payload}
              keys={workspace.keys}
              identity={workspace.identity}
              dictionary={dictionary}
              locale={locale}
              onRestored={(restored, next) =>
                workspace.setLibrary((current) => ({
                  ...current,
                  entries: current.entries.map((candidate) => (candidate.id === row.id ? { ...candidate, payload: restored, handle: next, updatedAt: new Date().toISOString() } : candidate)),
                }))
              }
            />
          ) : null;
        })()}
        {entry.source === 'variant' && entry.visibility !== 'party' && isCharacterOptionKind(entry.kind) && (
          <p className="text-2xs text-warning">{t.variantHidden}</p>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-3">
          {entry.contentId && entry.source !== 'srd' && (
            <Button type="button" size="sm" variant="secondary" icon="pencil" disabled={busy !== null} onClick={() => edit(entry.contentId as string)}>
              {t.edit}
            </Button>
          )}
          {entry.contentId && entry.source !== 'srd' && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon="clock"
              aria-expanded={history === entry.contentId}
              onClick={() => setHistory(history === entry.contentId ? null : (entry.contentId as string))}
            >
              {history === entry.contentId ? dictionary.contentHistory.close : dictionary.contentHistory.open}
            </Button>
          )}
          {slug && (
            <>
              <a href={templateHref(entry.kind, slug, false)} className="realm-btn realm-btn--secondary realm-btn--sm">
                <Icon name="files" />
                <span>{t.useTemplate}</span>
              </a>
              <a href={templateHref(entry.kind, slug, true)} className="realm-btn realm-btn--secondary realm-btn--sm" title={t.variantHint}>
                <Icon name="wrench" />
                <span>{t.createVariant}</span>
              </a>
            </>
          )}
          {entry.source === 'srd' && (
            <>
              <ConfirmButton
                variant="danger"
                icon="ban"
                confirmLabel={t.removeConfirm}
                busy={busy === entry.key}
                disabled={busy !== null}
                onConfirm={() => removeSrd(entry)}
              >
                {t.remove}
              </ConfirmButton>
              <p className="text-2xs text-fg-muted">{t.removeHint}</p>
            </>
          )}
          {entry.source !== 'srd' && (
            <ConfirmButton
              variant="danger"
              icon={entry.source === 'variant' ? 'rotate-ccw' : 'trash'}
              confirmLabel={entry.source === 'variant' ? t.resetConfirm : t.deleteConfirm}
              busy={busy === entry.key}
              disabled={busy !== null}
              onConfirm={() => deleteEntry(entry)}
            >
              {entry.source === 'variant' ? t.resetVariant : t.deleteContent}
            </ConfirmButton>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.createLabel}</p>
        <div className="flex flex-wrap gap-2">
          {WIZARD_KINDS.map((value) => (
            <a key={value} href={`${base}/new?kind=${value}`} className="realm-btn realm-btn--secondary realm-btn--sm">
              <Icon name={CREATE_ICONS[value]} />
              <span>{dictionary.contentWizard.titles.new[value]}</span>
            </a>
          ))}
        </div>
      </div>
      {error && <Alert tone="danger">{t.actionFailed}</Alert>}

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <SearchField
          label={t.search}
          value={query}
          onChange={(value) => {
            setQuery(value);
            setLimit(PAGE_SIZE);
          }}
          placeholder={t.searchPlaceholder}
          clearLabel={dictionary.ui.clearSearch}
        />
        <SegmentedControl<SourceFilter>
          label={t.sourceFilter}
          value={source}
          onChange={(value) => {
            setSource(value);
            setLimit(PAGE_SIZE);
          }}
          options={(['all', 'srd', 'campaign', 'variant'] as const).map((value) => ({ value, label: t.sources[value] }))}
        />
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t.kindFilter}>
        {[null, ...kindOptions].map((value) => (
          <Button
            key={value ?? 'all'}
            type="button"
            size="sm"
            variant={kind === value ? 'primary' : 'secondary'}
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value);
              setLimit(PAGE_SIZE);
            }}
          >
            {value ? `${t.kinds[value]} (${counts.get(value) ?? 0})` : t.allKinds}
          </Button>
        ))}
      </div>

      <p className="text-2xs text-fg-muted" aria-live="polite">
        {formatMessage(t.count, { shown: shown.length, total: filtered.length })}
      </p>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-line-subtle realm-surface px-4 py-6 text-center text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ul className="divide-y divide-line-subtle overflow-hidden rounded-xl border border-line realm-surface">
          {shown.map((entry) => {
            const expanded = open === entry.key;
            return (
              <li key={entry.key}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-surface-hover"
                  aria-haspopup="dialog"
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : entry.key)}
                >
                  <span className="min-w-0 flex-1 font-medium text-fg">{name(entry)}</span>
                  <span className="text-2xs text-fg-muted">{facts(entry)}</span>
                  <Tag>{t.kindTags[entry.kind]}</Tag>
                  <Tag variant={SOURCE_VARIANT[entry.source]}>{t.sourceTags[entry.source]}</Tag>
                  {entry.visibility && <Tag>{t.visibility[entry.visibility]}</Tag>}
                  <AiTag lang={locale} marked={aiOf(entry)} />
                  {entry.source === 'campaign' && entry.contentId && Object.hasOwn(unlocked, entry.contentId) && <Tag variant="success">{t.unlockedTag}</Tag>}
                  <Icon name="chevron-right" className="text-fg-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <DetailDrawer open={openEntry !== undefined} title={openEntry ? name(openEntry) : ''} subtitle={openEntry ? facts(openEntry) : undefined} picture={openEntry && <EntryPicture entry={openEntry} data={library.entries.find((row) => row.id === openEntry.contentId)?.payload.data} />} onClose={() => setOpen(null)} closeLabel={dictionary.ui.close}>
        {openEntry && detailOf(openEntry)}
      </DetailDrawer>

      {filtered.length > shown.length && (
        <Button variant="secondary" size="sm" icon="chevron-down" onClick={() => setLimit(limit + PAGE_SIZE)}>
          {t.showMore}
        </Button>
      )}
    </div>
  );
}
