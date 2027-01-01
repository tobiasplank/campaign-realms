/**
 * Version history of one content row (plan section 7.8): earlier versions
 * with their changes up to the current one, and restoring a version as a
 * new revision. The history itself is never rewritten, so restoring needs no
 * second question.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import { PlaceholderRows } from '../base/Placeholder';
import { fieldLabel, weightText } from './fieldLabels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { formatMessage } from '../../lib/ui/format';
import { fetchContentRevisions, openContentRevision, saveCampaignContent, type ContentHandle, type OpenRevisionResult } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import { saveWithRetry } from '../../lib/campaignContent/library';
import { onlyFormattingDiffers, withoutMarks } from '../../lib/campaignContent/shownText';
import { diffFields, fieldText, wearerCount, type FieldPath, type FieldValue } from '../../lib/campaignContent/diff';
import type { EntryKind, EntryPayload } from '../../lib/campaignContent/payload';
import type { ContentIn } from '../../lib/campaignContent/registry';
import { showToast } from '../../lib/ui/toast';

/** `plan_limits.max_revisions_per_item` of the free plan */
const KEPT_REVISIONS = 5;

interface HistoryPanelProps {
  campaignId: string;
  /** The entry's name */
  name: string;
  /** Handle and payload of the current revision */
  handle: ContentHandle;
  current: EntryPayload;
  keys: CampaignKeys;
  identity: Identity;
  dictionary: TranslationDictionary;
  locale: string;
  /** After a restore: the stored payload and its new handle */
  onRestored: (payload: EntryPayload, handle: ContentHandle) => void;
  onClose: () => void;
}

/** A stored version of a rules entry; notes and the manifest have no history here */
type EntryVersion = Extract<ContentIn<typeof LIBRARY_CONTENT>, { kind: EntryKind }>;

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; versions: OpenRevisionResult<typeof LIBRARY_CONTENT>[] };

export default function HistoryPanel({ campaignId, name, handle, current, keys, identity, dictionary, locale, onRestored, onClose }: HistoryPanelProps) {
  const t = dictionary.contentHistory;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    fetchContentRevisions(campaignId, handle.id)
      .then((records) => Promise.all(records.map((record) => openContentRevision(LIBRARY_CONTENT, record, handle))))
      .then((versions) => {
        if (!active) return;
        setState({ kind: 'ready', versions });
        setSelected(versions.find((version) => version.ok)?.revision ?? null);
      })
      .catch((err) => {
        console.error('[content] Loading the history failed:', err);
        if (active) setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload after every new revision of the row
  }, [campaignId, handle.id, handle.revision]);

  const restore = async ({ kind, payload }: EntryVersion, revision: number) => {
    setBusy(true);
    setFailed(false);
    try {
      const next = await saveWithRetry(() =>
        saveCampaignContent(LIBRARY_CONTENT, { campaignId, kind, visibility: handle.visibility, payload, previous: handle }, keys, identity),
      );
      onRestored(payload, next);
      showToast(formatMessage(t.restored, { revision, current: next.revision }));
      onClose();
    } catch (err) {
      console.error('[content] Restoring a version failed:', err);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const valueText = (value: FieldValue | undefined, path: FieldPath) => wearerCount(value, path) ?? weightText(value, path, locale) ?? (withoutMarks(fieldText(value, locale)) || t.emptyValue);

  const version = state.kind === 'ready' ? state.versions.find((candidate) => candidate.revision === selected) : undefined;
  const entry = version?.ok && version.value.kind !== 'note' && version.value.kind !== 'ruleset' ? version.value : null;
  const changes = entry ? diffFields(entry.payload, current) : [];
  const savedLine = (saved: OpenRevisionResult<typeof LIBRARY_CONTENT>) => {
    if (!saved.ok) return t.closed;
    const date = dateFormat.format(new Date(saved.savedAt));
    if (!saved.authorName && saved.former) return formatMessage(t.savedBy, { date, author: dictionary.ui.formerMember });
    return saved.authorName ? formatMessage(t.savedBy, { date, author: saved.authorName }) : date;
  };

  return (
    <Dialog
      open
      title={t.open}
      description={name}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        entry && version && changes.length > 0 ? (
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {dictionary.ui.cancel}
            </Button>
            <Button variant="primary" icon="rotate-ccw" busy={busy} disabled={busy} onClick={() => void restore(entry, version.revision)}>
              {formatMessage(t.restoreVersion, { revision: version.revision })}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {failed && <Alert tone="danger">{t.restoreFailed}</Alert>}
        {state.kind === 'loading' && (
          <div role="status">
            <span className="sr-only">{t.loading}</span>
            <PlaceholderRows count={3} className="h-14" />
          </div>
        )}
        {state.kind === 'failed' && <Alert tone="danger">{t.failed}</Alert>}
        {state.kind === 'ready' && state.versions.length === 0 && <p className="text-sm text-fg-secondary">{t.empty}</p>}
        {state.kind === 'ready' && state.versions.length > 0 && (
          <ChoiceRows
            label={formatMessage(t.nowVersion, { revision: handle.revision })}
            value={selected === null ? null : String(selected)}
            onChange={(value) => setSelected(Number(value))}
            options={state.versions.map((saved) => ({ value: String(saved.revision), label: formatMessage(t.version, { revision: saved.revision }), detail: savedLine(saved) }))}
            hint={formatMessage(t.limit, { count: KEPT_REVISIONS })}
          />
        )}
        {version && !version.ok && <Alert tone="warning">{version.reason === 'no-key' ? t.unreadable : t.damaged}</Alert>}
        {entry && version && (
          <section className="space-y-2" aria-labelledby="history-changes">
            <h3 id="history-changes" className="font-serif text-xl font-medium">
              {t.changesSince}
            </h3>
            {changes.length === 0 ? (
              <p className="text-xs text-fg-secondary">{t.noChanges}</p>
            ) : (
              <>
                <dl className="realm-surface realm-list-rule px-4">
                  {changes.map((change) => (
                    <div key={change.path.join('/')} className="space-y-0.5 py-2.5 text-xs">
                      <dt className="font-bold">{fieldLabel(change.path, dictionary)}</dt>
                      <dd className="whitespace-pre-line break-words text-fg-secondary">{formatMessage(t.was, { revision: version.revision, value: valueText(change.before, change.path) })}</dd>
                      <dd className="whitespace-pre-line break-words">{formatMessage(t.isNow, { value: valueText(change.after, change.path) })}</dd>
                      {onlyFormattingDiffers(fieldText(change.before, locale), fieldText(change.after, locale)) && <dd className="text-fg-secondary">{t.onlyFormatting}</dd>}
                    </div>
                  ))}
                </dl>
                <p className="text-2xs text-fg-secondary">{t.restoreHint}</p>
              </>
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}
