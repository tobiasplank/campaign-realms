/**
 * The open entry of the campaign's library (redesign, plan
 * 20261230_plan_redesign_foundation.md, stage 10): its rules, who may use it
 * and what a DM can do with it. SRD entries become variants or templates,
 * own content is edited, restored and deleted. Everything can be disabled in
 * this campaign and comes back from the tab "Disabled".
 */
import { useState } from 'react';
import { later } from '../base/Later';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import EntryDetail from './EntryDetail';
import UnlockEditor, { type UnlockTargets } from './UnlockEditor';
import { AiNote } from '../campaign/assistant/AiTag';
import { setEditTarget } from './wizard/handoff';
import type { ContentWorkspace } from './workspace';
import { ContentRequestError, saveCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import { keepAiMark } from '../../lib/campaignContent/aiMark';
import type { WizardKind } from '../../lib/campaignContent/drafts';
import { contentDependencies, isCharacterOptionKind, setCharacterOption } from '../../lib/campaignContent/characterContent';
import { reconcileUnlocks } from '../../lib/campaignContent/unlocks';
import { deleteLibraryContent, loadCampaignLibrary, saveWithRetry } from '../../lib/campaignContent/library';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import type { CharacterOptionRule } from '../../lib/campaignContent/payload';
import { disableEntries, disableKeyOf, forgetContent, type LibraryKind, type ResolvedEntry } from '../../lib/campaignContent/resolve';
import FormerNote from '../campaign/former/FormerNote';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import '../../styles/library.css';

// Loaded when it is shown (fix plan S8)
const HistoryDialog = later(() => import('./HistoryPanel'));

/** Wizard kind that edits a library kind (monsters are campaign creatures) */
const wizardKindOf = (kind: LibraryKind): WizardKind => (kind === 'monster' ? 'creature' : kind);

interface LibraryEntryProps {
  workspace: ContentWorkspace;
  entry: ResolvedEntry;
  name: string;
  targets: UnlockTargets;
}

export default function LibraryEntry({ workspace, entry, name, targets }: LibraryEntryProps) {
  const { dictionary, locale, library } = workspace;
  const t = dictionary.contentManager;
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      console.error('[content] Action failed:', err);
      showToast(t.actionFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const disable = () =>
    run(async () => {
      await workspace.changeManifest((manifest) => disableEntries(manifest, [disableKeyOf(entry)]));
      showToast(formatMessage(t.disabledDone, { name }));
    });

  // The manifest forgets the row first: if deleting fails, the row shows up again as own content.
  // A commoner loses its DM part first, so a failure never leaves the DM part without its profile.
  const deleteEntry = () =>
    run(async () => {
      const id = entry.contentId;
      if (!id) return;
      const ids = [...(entry.gmContentId ? [entry.gmContentId] : []), id];
      try {
        await deleteLibraryContent(
          workspace.campaignId,
          ids,
          () => workspace.changeManifest((manifest) => ids.reduce(forgetContent, manifest)),
          (rowId) => workspace.setLibrary((current) => ({ ...current, entries: current.entries.filter((row) => row.id !== rowId) })),
        );
      } catch (err) {
        console.error('[content] Deleting an entry failed:', err instanceof ContentRequestError ? err.status : 'unknown');
        showFailure(err, t.actionFailed, err instanceof ContentRequestError && err.status === 403);
      }
    });

  const row = entry.contentId ? library.entries.find((candidate) => candidate.id === entry.contentId) : undefined;
  const payload = row?.payload;
  const gmPayload = entry.gmContentId ? library.entries.find((candidate) => candidate.id === entry.gmContentId)?.payload : undefined;

  // DM roles take back the assistant's mark once they made the entry their own; the unlock stays as it is
  const removeAi = async () => {
    if (!row) return false;
    const next = keepAiMark({ ...row.payload, ai: false }, null);
    const handle = await saveWithRetry(() =>
      saveCampaignContent(LIBRARY_CONTENT, { campaignId: workspace.campaignId, kind: row.kind, visibility: row.handle.visibility, payload: next, previous: row.handle }, workspace.keys, workspace.identity),
    );
    workspace.setLibrary((current) => ({
      ...current,
      entries: current.entries.map((candidate) => (candidate.id === row.id ? { ...candidate, payload: next, handle, updatedAt: new Date().toISOString() } : candidate)),
    }));
  };

  // Unlocking also unlocks the campaign content the entry needs with the same rule;
  // then the content is encrypted for the players in scope (phase 10b).
  // The window that asked stays open when it fails and says why, so the error goes on to it.
  const setUnlockRule = async (rule: CharacterOptionRule | null) => {
    if (!row) return;
    const needed = rule ? contentDependencies(row).filter((dependency) => library.entries.some((candidate) => candidate.id === dependency)) : [];
    setBusy(true);
    try {
      await workspace.changeManifest((manifest) => setCharacterOption(manifest, [row.id, ...needed], rule));
      await reconcileUnlocks(workspace.campaignId, workspace.keys, workspace.identity);
      const fresh = await loadCampaignLibrary(workspace.campaignId, workspace.keys, workspace.identity, { toRead: true });
      workspace.setLibrary(() => fresh);
      showToast(t.unlockScope.saved);
    } finally {
      setBusy(false);
    }
  };

  const base = `/campaigns/${workspace.publicId}/content`;
  const edit = (contentId: string) => {
    setEditTarget({ campaignId: workspace.campaignId, contentId });
    window.location.assign(`${base}/edit`);
  };
  const slug = entry.source === 'srd' ? entry.srdKey?.split(':')[2] : undefined;
  const templateHref = (from: string, variant: boolean) => `${base}/new?kind=${wizardKindOf(entry.kind)}&template=${encodeURIComponent(from)}${variant ? '&variant=1' : ''}`;

  return (
    <div className="space-y-6">
      {payload?.ai && <AiNote lang={locale} marked={payload.ai} onRemove={removeAi} />}
      <FormerNote rows={library.entries.filter((candidate) => candidate.id === entry.contentId || candidate.id === entry.gmContentId).map((candidate) => candidate.handle)} isDm />
      <EntryDetail entry={entry} payload={payload} gmPayload={gmPayload} locale={locale} dictionary={dictionary} library={library} />
      {entry.source === 'campaign' && entry.contentId && isCharacterOptionKind(entry.kind) && (
        <UnlockEditor name={name} rule={library.ruleset.manifest.characterOptions[entry.contentId]} targets={targets} locale={locale} busy={busy} dictionary={dictionary} onSave={setUnlockRule} />
      )}
      {entry.source === 'variant' && entry.visibility !== 'party' && isCharacterOptionKind(entry.kind) && <p className="text-2xs text-warning">{t.variantHidden}</p>}

      {slug && (
        <ul className="realm-library-ways realm-surface realm-list-rule">
          {(
            [
              [true, t.createVariant, t.variantHint],
              [false, t.useTemplate, t.templateHint],
            ] as const
          ).map(([variant, label, hint]) => (
            <li key={label}>
              <a href={templateHref(slug, variant)}>
                <span className="min-w-0 flex-1">
                  <strong className="block text-xs">{label}</strong>
                  <span className="block text-2xs text-fg-secondary">{hint}</span>
                </span>
                <Icon name="chevron-right" />
              </a>
            </li>
          ))}
        </ul>
      )}
      <div>
        <ConfirmButton variant="secondary" icon="ban" confirmLabel={t.disableConfirm} busy={busy} disabled={busy} onConfirm={disable}>
          {t.disable}
        </ConfirmButton>
        <p className="text-2xs text-fg-secondary">{t.disableHint}</p>
      </div>
      {entry.source !== 'srd' && (
        <div className="flex flex-wrap items-center gap-x-4">
          {entry.contentId && (
            <>
              <Button icon="pencil" disabled={busy} onClick={() => edit(entry.contentId as string)}>
                {t.edit}
              </Button>
              <Button icon="clock" aria-haspopup="dialog" onClick={() => setHistory(true)}>
                {dictionary.contentHistory.open}
              </Button>
            </>
          )}
          <ConfirmButton
            variant="danger"
            icon={entry.source === 'variant' ? 'rotate-ccw' : 'trash'}
            confirmLabel={entry.source === 'variant' ? t.resetConfirm : t.deleteConfirm}
            busy={busy}
            disabled={busy}
            onConfirm={deleteEntry}
          >
            {entry.source === 'variant' ? t.resetVariant : t.deleteContent}
          </ConfirmButton>
        </div>
      )}
      {history && row && (
        <HistoryDialog
          campaignId={workspace.campaignId}
          name={name}
          handle={row.handle}
          current={row.payload}
          keys={workspace.keys}
          identity={workspace.identity}
          dictionary={dictionary}
          locale={locale}
          onClose={() => setHistory(false)}
          onRestored={(restored, next) =>
            workspace.setLibrary((current) => ({
              ...current,
              entries: current.entries.map((candidate) => (candidate.id === row.id ? { ...candidate, payload: restored, handle: next, updatedAt: new Date().toISOString() } : candidate)),
            }))
          }
        />
      )}
    </div>
  );
}
