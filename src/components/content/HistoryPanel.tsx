/**
 * Version history of one content row (plan section 7.8): earlier versions
 * with their changes up to the current one, and restoring a version as a
 * new revision. The history itself is never rewritten.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import { fieldLabel } from './fieldLabels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/library';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { formatMessage } from '../../lib/ui/format';
import { fetchContentRevisions, openContentRevision, saveCampaignContent, type ContentHandle, type OpenRevisionResult } from '../../lib/campaignContent/client';
import { saveWithRetry } from '../../lib/campaignContent/library';
import { diffFields, fieldText, type FieldValue } from '../../lib/campaignContent/diff';
import type { EntryPayload } from '../../lib/campaignContent/payload';
import { showToast } from '../../lib/ui/toast';

/** `plan_limits.max_revisions_per_item` of the free plan */
const KEPT_REVISIONS = 5;

interface HistoryPanelProps {
  campaignId: string;
  /** Handle and payload of the current revision */
  handle: ContentHandle;
  current: EntryPayload;
  keys: CampaignKeys;
  identity: Identity;
  dictionary: TranslationDictionary;
  locale: string;
  /** After a restore: the stored payload and its new handle */
  onRestored: (payload: EntryPayload, handle: ContentHandle) => void;
}

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; versions: OpenRevisionResult[] };

export default function HistoryPanel({ campaignId, handle, current, keys, identity, dictionary, locale, onRestored }: HistoryPanelProps) {
  const t = dictionary.contentHistory;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    fetchContentRevisions(campaignId, handle.id)
      .then((records) => Promise.all(records.map((record) => openContentRevision(record, handle))))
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

  const restore = async (payload: EntryPayload, revision: number) => {
    setBusy(true);
    setMessage(null);
    try {
      const next = await saveWithRetry(() =>
        saveCampaignContent({ campaignId, kind: handle.kind, visibility: handle.visibility, payload, previous: handle }, keys, identity),
      );
      onRestored(payload, next);
      showToast(formatMessage(t.restored, { revision, current: next.revision }));
    } catch (err) {
      console.error('[content] Restoring a version failed:', err);
      setMessage({ tone: 'danger', text: t.restoreFailed });
    } finally {
      setBusy(false);
    }
  };

  const valueText = (value: FieldValue | undefined) => fieldText(value) || t.emptyValue;

  return (
    <section className="space-y-3 rounded-xl border border-line-subtle realm-surface p-4" aria-label={t.open}>
      <p className="text-2xs text-fg-faint">{formatMessage(t.limit, { count: KEPT_REVISIONS })}</p>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {state.kind === 'loading' && (
        <p className="flex items-center gap-2 text-xs text-fg-muted">
          <Icon name="loader" className="animate-spin text-accent" />
          {t.loading}
        </p>
      )}
      {state.kind === 'failed' && <Alert tone="danger">{t.failed}</Alert>}
      {state.kind === 'ready' && state.versions.length === 0 && <p className="text-xs text-fg-muted">{t.empty}</p>}
      {state.kind === 'ready' && state.versions.length > 0 && (
        <div className="grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
          <ul className="space-y-1" aria-label={t.open}>
            <li className="rounded-lg px-3 py-2 text-xs text-fg-muted">{formatMessage(t.current, { revision: handle.revision })}</li>
            {state.versions.map((version) => (
              <li key={version.revision}>
                <button
                  type="button"
                  className={`w-full rounded-lg border px-3 py-2 text-left text-xs ${
                    selected === version.revision ? 'border-line-accent bg-brand/10 text-fg' : 'border-transparent text-fg-secondary hover:bg-surface-hover'
                  }`}
                  aria-pressed={selected === version.revision}
                  onClick={() => setSelected(version.revision)}
                >
                  <span className="block font-semibold">{formatMessage(t.version, { revision: version.revision })}</span>
                  {version.ok && (
                    <span className="block text-2xs text-fg-muted">
                      {version.authorName ? formatMessage(t.savedBy, { date: dateFormat.format(new Date(version.savedAt)), author: version.authorName }) : dateFormat.format(new Date(version.savedAt))}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 space-y-3">
            {(() => {
              const version = state.versions.find((candidate) => candidate.revision === selected);
              if (!version) return null;
              if (!version.ok) return <Alert tone="warning">{version.reason === 'no-key' ? t.unreadable : t.damaged}</Alert>;
              if (version.value.kind === 'note' || version.value.kind === 'ruleset' || version.value.kind === 'party' || version.value.kind === 'advancements' || version.value.kind === 'currencies' || version.value.kind === 'wiki' || version.value.kind === 'wiki_fragment' || version.value.kind === 'wiki_comment' || version.value.kind === 'encounter' || version.value.kind === 'journal' || version.value.kind === 'journal_comment' || version.value.kind === 'world' || version.value.kind === 'calendar' || version.value.kind === 'plan_folder' || version.value.kind === 'plan_entry' || version.value.kind === 'item_conditions' || version.value.kind === 'quest' || version.value.kind === 'quest_secret' || version.value.kind === 'shop' || version.value.kind === 'shop_secret' || version.value.kind === 'quest_veil' || version.value.kind === 'text_fragment' || version.value.kind === 'quest_settings' || version.value.kind === 'world_secret' || version.value.kind === 'encounter_report' || version.value.kind === 'quest_board' || version.value.kind === 'whereabouts' || version.value.kind === 'encounter_note') return null;
              const payload = version.value.payload;
              const changes = diffFields(payload, current);
              return (
                <>
                  <h4 className="text-xs font-semibold text-heading">{t.changes}</h4>
                  {changes.length === 0 ? (
                    <p className="text-xs text-fg-muted">{t.noChanges}</p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-line-subtle">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-surface-sunken text-fg-muted">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.field}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.before}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.after}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-subtle">
                          {changes.map((change) => (
                            <tr key={change.path.join('/')} className="align-top">
                              <th scope="row" className="px-3 py-2 font-medium text-fg-secondary">{fieldLabel(change.path, dictionary)}</th>
                              <td className="whitespace-pre-line px-3 py-2 text-danger">{valueText(change.before)}</td>
                              <td className="whitespace-pre-line px-3 py-2 text-success">{valueText(change.after)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {changes.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3">
                      <ConfirmButton variant="secondary" icon="rotate-ccw" confirmLabel={t.restoreConfirm} busy={busy} disabled={busy} onConfirm={() => restore(payload, version.revision)}>
                        {t.restore}
                      </ConfirmButton>
                      <p className="text-2xs text-fg-muted">{t.restoreHint}</p>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}
    </section>
  );
}
