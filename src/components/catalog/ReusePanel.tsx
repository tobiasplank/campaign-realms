/**
 * Copying a catalog entry into another campaign and transferring
 * corrections between its copies (plan sections 7.3 and 7.7, phase 11c).
 * Only the creator's own copies take part; read-only player entries never
 * reach this panel.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import OptionCard from '../base/OptionCard';
import { LoadingNote } from '../base/Placeholder';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import { fieldLabel } from '../content/fieldLabels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import { isCampaignDm } from '../../lib/rbac';
import { ContentRequestError, ContentSaveError, fetchContentRevisions, openContentRevision, saveCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import { loadCampaignLibrary, saveWithRetry, type CampaignLibrary } from '../../lib/campaignContent/library';
import type { FieldPath, FieldValue } from '../../lib/campaignContent/diff';
import type { CatalogEntry, CatalogGroup } from '../../lib/catalog/model';
import type { CampaignSource, CatalogCampaign } from '../../lib/catalog/sync';
import ChangedText from './ChangedText';
import { applyFields, decidedFields, planTransfer, type ConflictDecision, type PlannedField } from '../../lib/catalog/transfer';
import { copyIntoCampaign, rowsOf, type LibraryRow } from '../../lib/catalog/copy';
import { onlyFormattingDiffers } from '../../lib/campaignContent/shownText';
import { showToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import '../../styles/catalog.css';

export type Reuse = 'copy' | 'transfer';

interface ReuseDialogsProps {
  open: Reuse | null;
  onClose: () => void;
  /** The entry, below the title */
  name: string;
  own: CatalogEntry[];
  locale: string;
  group: CatalogGroup;
  dictionary: TranslationDictionary;
  identity: Identity;
  campaigns: readonly CatalogCampaign[];
  sources: Map<string, CampaignSource>;
  title: (campaignId: string) => string;
  valueText: (value: FieldValue | undefined, path: FieldPath) => string;
  /** Called after content was saved, so the catalog syncs again */
  onChanged: () => void;
}

const comparable = (payload: object): Record<string, unknown> => Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'v' && key !== 'lineageId'));

function failureText(err: unknown, campaign: string, dictionary: TranslationDictionary): string {
  const t = dictionary.catalog.reuse;
  let reason = t.reasons.failed;
  if (err instanceof ContentSaveError && err.code === 'invalid-payload') reason = t.reasons.invalid;
  else if (err instanceof ContentRequestError) reason = err.status === 409 ? t.reasons.conflict : err.status === 413 ? t.reasons.quota : err.message || t.reasons.failed;
  return formatMessage(t.resultFailed, { campaign, reason });
}

/** The member's own copies in campaigns where they lead: only these are copied and corrected */
export const ownCopies = (group: CatalogGroup, sources: ReadonlyMap<string, CampaignSource>): CatalogEntry[] =>
  group.members.filter((member) => {
    const campaign = sources.get(member.campaignId)?.campaign;
    return !member.readonly && campaign !== undefined && isCampaignDm(campaign.role);
  });

export default function ReuseDialogs({ open, onClose, name, own, locale, group, dictionary, identity, campaigns, sources, title, valueText, onChanged }: ReuseDialogsProps) {
  // Libraries are opened once per campaign while the panel is open
  const libraries = useRef(new Map<string, Promise<CampaignLibrary>>());
  // A new sync means new revisions: open the libraries again
  const syncedFrom = useRef(sources);
  if (syncedFrom.current !== sources) {
    syncedFrom.current = sources;
    libraries.current.clear();
  }
  const library = (campaignId: string): Promise<CampaignLibrary> => {
    const cached = libraries.current.get(campaignId);
    if (cached) return cached;
    const keys = sources.get(campaignId)?.keys;
    const loading = keys ? loadCampaignLibrary(campaignId, keys, identity) : Promise.reject(new Error('campaign keys missing'));
    loading.catch(() => libraries.current.delete(campaignId));
    libraries.current.set(campaignId, loading);
    return loading;
  };
  const memberLabel = (member: CatalogEntry) => [title(member.campaignId), formatMessage(dictionary.catalog.detail.revision, { revision: member.revision })].join(', ');
  const section = { name, onClose, dictionary, identity, sources, own, library, title, memberLabel, onChanged };

  if (open === 'copy' && own.length > 0) return <CopyDialog {...section} {...{ locale, group, campaigns }} />;
  if (open === 'transfer' && own.length > 1) return <TransferDialog {...section} valueText={valueText} />;
  return null;
}

// ---------------------------------------------------------------------------
// Copying
// ---------------------------------------------------------------------------

interface SectionProps {
  name: string;
  onClose: () => void;
  dictionary: TranslationDictionary;
  identity: Identity;
  sources: Map<string, CampaignSource>;
  own: CatalogEntry[];
  library: (campaignId: string) => Promise<CampaignLibrary>;
  title: (campaignId: string) => string;
  memberLabel: (member: CatalogEntry) => string;
  onChanged: () => void;
}

function CopyDialog({ name, onClose, locale, group, dictionary, identity, campaigns, sources, own, library, title, memberLabel, onChanged }: SectionProps & { locale: string; group: CatalogGroup; campaigns: readonly CatalogCampaign[] }) {
  const t = dictionary.catalog.reuse;
  const used = new Set(group.members.map((member) => member.campaignId));
  const targets = campaigns.filter((campaign) => isCampaignDm(campaign.role) && !used.has(campaign.id) && !sources.get(campaign.id)?.failed);
  const [sourceId, setSourceId] = useState(own[0].contentId);
  const [targetId, setTargetId] = useState(targets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null);
  const target = targets.some((campaign) => campaign.id === targetId) ? targetId : (targets[0]?.id ?? '');

  const copy = async () => {
    const member = own.find((candidate) => candidate.contentId === sourceId) ?? own[0];
    setBusy(true);
    setMessage(null);
    let done = 0;
    let total = 0;
    try {
      const [from, to] = await Promise.all([library(member.campaignId), library(target)]);
      const keys = sources.get(target)?.keys;
      if (!keys) throw new Error('campaign keys missing');
      const result = await copyIntoCampaign({
        contentId: member.contentId,
        from: { library: from, records: sources.get(member.campaignId)?.records ?? [] },
        to: { campaignId: target, library: to, keys },
        identity,
        onStored: (stored, of) => {
          done = stored;
          total = of;
        },
      });
      if (!result.ok) {
        const text = result.reason === 'foreign-dependency' ? formatMessage(t.copyForeign, { names: result.names.join(', ') }) : result.reason === 'already-there' ? t.copyAlready : t.copyMissing;
        setMessage({ tone: 'warning', text });
        return;
      }
      total = result.total;
      showToast(formatMessage(total === 1 ? t.copied.one : t.copied.several, { campaign: title(target), count: total }));
      if (result.unruled.length > 0) {
        const items = new Intl.ListFormat(locale, { type: 'conjunction' }).format(result.unruled.map((name) => formatMessage(t.quoted, { name })));
        setMessage({ tone: 'warning', text: formatMessage(result.unruled.length === 1 ? t.fitsAll.one : t.fitsAll.several, { items, campaign: title(target) }) });
      }
      onChanged();
    } catch (err) {
      console.error('[catalog] Copying failed:', err);
      const reason = failureText(err, title(target), dictionary);
      setMessage({ tone: 'danger', text: total > 0 ? formatMessage(t.copyStopped, { done, total, reason }) : reason });
      if (done > 0) onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      size="sm"
      title={t.copyHeading}
      unsaved={false}
      description={name}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        targets.length > 0 && (
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {dictionary.ui.cancel}
            </Button>
            <Button variant="primary" busy={busy} disabled={busy || !target} onClick={() => void copy()}>
              {t.copyButton}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-fg-secondary">{t.copyIntro}</p>
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {targets.length === 0 ? (
          <p className="text-sm text-fg">{t.noTargets}</p>
        ) : (
          <>
            {own.length > 1 ? (
              <SelectField label={t.copySource} value={sourceId} onChange={setSourceId} options={own.map((member) => ({ value: member.contentId, label: memberLabel(member) }))} />
            ) : (
              <div>
                <p className="realm-field-label">{t.copySource}</p>
                <p className="text-sm text-fg">{memberLabel(own[0])}</p>
              </div>
            )}
            <SelectField label={t.copyTarget} value={target} onChange={setTargetId} options={targets.map((campaign) => ({ value: campaign.id, label: campaign.title }))} />
          </>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Transferring corrections
// ---------------------------------------------------------------------------

interface Version {
  revision: number;
  payload: Record<string, unknown>;
}

interface TargetPlan {
  member: CatalogEntry;
  row: LibraryRow | null;
  fields: PlannedField[];
}

type BaseState = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; current: LibraryRow; versions: Version[]; refsFor: Map<string, Map<string, string>>; sourceIds: Set<string>; targets: TargetPlan[] };

function TransferDialog({ name, onClose, dictionary, identity, sources, own, library, title, memberLabel, valueText, onChanged }: SectionProps & { valueText: ReuseDialogsProps['valueText'] }) {
  const t = dictionary.catalog.reuse;
  const [sourceId, setSourceId] = useState(own[0].contentId);
  const [state, setState] = useState<BaseState>({ kind: 'loading' });
  const [base, setBase] = useState<number | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  /** What was decided about conflicts, by field key */
  const [decisions, setDecisions] = useState<ReadonlyMap<string, ConflictDecision>>(new Map());
  const reasonId = useId();
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ summary: string; lines: { ok: boolean; text: string }[] } | null>(null);
  const waiting = useDelayedFlag(state.kind === 'loading');
  const member = own.find((candidate) => candidate.contentId === sourceId) ?? own[0];

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    // Another source has other values: what was decided about the last one doesn't count for it
    setDecisions(new Map());
    const load = async () => {
      const from = await library(member.campaignId);
      const current = rowsOf(from).find((row) => row.id === member.contentId);
      if (!current) throw new Error('source row missing');
      const records = await fetchContentRevisions(member.campaignId, member.contentId);
      const opened = await Promise.all(records.map((record) => openContentRevision(LIBRARY_CONTENT, record, current.handle)));
      const versions = opened.flatMap((version) => (version.ok && version.value.kind !== 'ruleset' ? [{ revision: version.revision, payload: comparable(version.value.payload) }] : []));
      const sourceRows = rowsOf(from);
      const targets = await Promise.all(
        own
          .filter((candidate) => candidate.contentId !== member.contentId)
          .map(async (candidate) => {
            const to = await library(candidate.campaignId).catch(() => null);
            return { member: candidate, rows: to ? rowsOf(to) : null };
          }),
      );
      // Campaign references move to the content with the same lineage in each target
      const refsFor = new Map<string, Map<string, string>>();
      for (const { member: candidate, rows } of targets) {
        const refs = new Map<string, string>();
        for (const row of sourceRows) {
          const match = rows?.find((other) => other.payload.lineageId === row.payload.lineageId && other.kind === row.kind);
          if (match) refs.set(row.id, `campaign:${match.id}@${match.handle.revision}`);
        }
        refsFor.set(candidate.contentId, refs);
      }
      return {
        current,
        versions,
        refsFor,
        sourceIds: new Set(sourceRows.map((row) => row.id)),
        targets: targets.map(({ member: candidate, rows }) => ({ member: candidate, row: rows?.find((row) => row.id === candidate.contentId) ?? null, fields: [] })),
      };
    };
    load()
      .then((value) => {
        if (!active) return;
        setState({ kind: 'ready', ...value });
        setBase(value.versions[0]?.revision ?? null);
      })
      .catch((err) => {
        console.error('[catalog] Loading the versions failed:', err);
        if (active) setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the library and the own campaign come with the page; reload only for another version or source
  }, [member.contentId, member.revision, sources]);

  const plans = useMemo(() => {
    if (state.kind !== 'ready' || base === null) return [];
    const version = state.versions.find((candidate) => candidate.revision === base);
    if (!version) return [];
    const after = comparable(state.current.payload);
    return state.targets.map((target) => ({
      ...target,
      fields: target.row ? planTransfer(version.payload, after, comparable(target.row.payload), state.refsFor.get(target.member.contentId) ?? new Map(), state.sourceIds) : [],
    }));
  }, [state, base]);

  const fieldKey = (target: TargetPlan, field: PlannedField) => `${target.member.contentId}:${field.path.join('/')}`;
  const decisionOf = (target: TargetPlan) => (field: PlannedField) => decisions.get(fieldKey(target, field));
  /** Without a decision a field stays there as it is */
  const decide = (key: string, decision: ConflictDecision | null) =>
    setDecisions((current) => {
      const next = new Map(current);
      if (decision) next.set(key, decision);
      else next.delete(key);
      return next;
    });
  /** Only texts can be adjusted by hand; other values are kept or taken over */
  const editable = (field: PlannedField) => typeof (field.target ?? field.after) === 'string' && (field.after === undefined || typeof field.after === 'string');
  const included = plans.filter((target) => target.row && !excluded.has(target.member.contentId));
  const selected = included.filter((target) => decidedFields(target.fields, decisionOf(target)).length > 0);
  /** Fields that are written, and those that keep what the other campaign has */
  const going = included.reduce((sum, target) => sum + decidedFields(target.fields, decisionOf(target)).length, 0);
  const staying = included.reduce((sum, target) => sum + target.fields.filter((field) => field.state !== 'same').length, 0) - going;

  const transfer = async () => {
    setBusy(true);
    const lines: { ok: boolean; text: string }[] = [];
    let done = 0;
    // One campaign after another; a failure doesn't stop the others
    for (const target of selected) {
      const row = target.row as LibraryRow;
      const campaign = title(target.member.campaignId);
      const keys = sources.get(target.member.campaignId)?.keys;
      try {
        if (!keys) throw new Error('campaign keys missing');
        const payload = applyFields(row.payload, decidedFields(target.fields, decisionOf(target)));
        const handle = await saveWithRetry(() => saveCampaignContent(LIBRARY_CONTENT, { campaignId: target.member.campaignId, kind: row.kind, visibility: row.visibility, payload, previous: row.handle }, keys, identity));
        done += 1;
        lines.push({ ok: true, text: formatMessage(t.resultSaved, { campaign, revision: handle.revision }) });
      } catch (err) {
        console.error('[catalog] Transferring a correction failed:', err);
        lines.push({ ok: false, text: failureText(err, campaign, dictionary) });
      }
    }
    setResults({ summary: formatMessage(t.transferResult, { done, total: selected.length }), lines });
    setBusy(false);
    setDecisions(new Map());
    if (done > 0) onChanged();
  };

  const values = (field: PlannedField) => {
    const [before, after, there] = [field.before, field.after, field.target].map((value) => valueText(value, field.path));
    const { onlyFormatting, emptyValue } = dictionary.contentHistory;
    // What stands there may be the new text already, only written differently: then nothing is left to decide but the look
    const likeNew = onlyFormattingDiffers(there, after);
    const rows = [
      { label: t.before, text: before, against: after },
      { label: t.after, text: after, against: before, alike: onlyFormatting },
      { label: t.there, text: there, against: likeNew ? after : before, alike: likeNew ? t.likeNew : onlyFormatting },
    ];
    return (
      <dl className="realm-surface realm-list-rule realm-catalog__values">
        {rows.map(({ label, ...row }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <ChangedText {...row} empty={emptyValue} />
            </dd>
          </div>
        ))}
      </dl>
    );
  };
  const stateText = (field: PlannedField) => (field.state === 'blocked' && field.after === undefined ? t.staysClosed : t.states[field.state]);

  return (
    <Dialog
      open
      title={t.transferHeading}
      unsaved={false}
      description={name}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        plans.some((target) => target.fields.some((field) => field.state !== 'same')) && (
          <>
            <p id={reasonId} className="w-full text-end text-xs text-fg-secondary" role="status">
              {going === 0 ? t.nothingChosen : formatMessage(staying === 0 ? t.going.all : t.going.some, { count: going, kept: staying })}
            </p>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {dictionary.ui.cancel}
            </Button>
            <Button variant="primary" busy={busy} disabled={busy || selected.length === 0} aria-describedby={reasonId} onClick={() => void transfer()}>
              {t.transferButton}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <p className="text-sm text-fg-secondary">{t.transferIntro}</p>
        {results && (
          <Alert tone={results.lines.every((line) => line.ok) ? 'success' : 'warning'} title={t.results}>
            {[results.summary, ...results.lines.map((line) => line.text)].map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </Alert>
        )}
        <SelectField
          label={t.transferSource}
          value={member.contentId}
          onChange={(value) => {
            setSourceId(value);
            setResults(null);
          }}
          options={own.map((candidate) => ({ value: candidate.contentId, label: memberLabel(candidate) }))}
        />
        {state.kind === 'ready' && state.versions.length > 0 && base !== null && (
          <SelectField
            label={t.transferBase}
            value={String(base)}
            onChange={(value) => setBase(Number(value))}
            options={state.versions.map((version) => ({ value: String(version.revision), label: formatMessage(t.transferBaseOption, { revision: version.revision }) }))}
          />
        )}
        {waiting && <LoadingNote>{t.loadingVersions}</LoadingNote>}
        {state.kind === 'failed' && <Alert tone="danger">{t.versionsFailed}</Alert>}
        {state.kind === 'ready' && state.versions.length === 0 && <p className="text-sm text-fg">{t.noBase}</p>}
        {state.kind === 'ready' && base !== null && plans.length > 0 && plans.every((target) => target.row && target.fields.length === 0) && <p className="text-sm text-fg">{t.noChanges}</p>}

        {plans
          .filter((target) => target.fields.length > 0 || !target.row)
          .map((target) => {
            const campaign = title(target.member.campaignId);
            const id = target.member.contentId;
            const changed = target.fields.filter((field) => field.state !== 'same');
            if (!target.row || changed.length === 0) {
              return (
                <p key={id} className="text-sm text-fg">
                  <span className="font-bold">{campaign}</span>: {target.row ? t.nothingToDo : t.targetUnavailable}
                </p>
              );
            }
            const others = target.fields.filter((field) => field.state !== 'conflict');
            return (
              <section key={id} className="space-y-5" aria-label={campaign}>
                <div className="realm-surface px-4 py-3">
                  <Checkbox
                    label={formatMessage(t.includeTarget, { campaign })}
                    checked={!excluded.has(id)}
                    onChange={(checked) =>
                      setExcluded((current) => {
                        const next = new Set(current);
                        if (checked) next.delete(id);
                        else next.add(id);
                        return next;
                      })
                    }
                  />
                </div>
                {changed
                  .filter((field) => field.state === 'conflict')
                  .map((field) => {
                    const key = fieldKey(target, field);
                    const label = fieldLabel(field.path, dictionary);
                    const decision = decisions.get(key);
                    const start = String(field.target ?? field.after ?? '');
                    return (
                      <div key={key} className="space-y-2">
                        <h3 className="realm-field-label">{label}</h3>
                        {values(field)}
                        <p className="text-sm font-bold text-gold">{t.states.conflict}</p>
                        <div role="radiogroup" aria-label={`${label}: ${t.decide}`} className="space-y-2">
                          <OptionCard
                            title={t.keepConflict}
                            checked={!decision}
                            onSelect={() => decide(key, null)}
                          />
                          <OptionCard
                            title={t.takeConflict}
                            checked={decision?.kind === 'take'}
                            onSelect={() => decide(key, { kind: 'take' })}
                          />
                          {editable(field) && <OptionCard title={t.adjustConflict} checked={decision?.kind === 'text'} onSelect={() => decision?.kind !== 'text' && decide(key, { kind: 'text', value: start })} />}
                        </div>
                        {decision?.kind === 'text' && <TextField label={t.adjustedValue} value={decision.value} rows={start.length > 30 ? 3 : undefined} onChange={(value) => decide(key, { kind: 'text', value })} />}
                      </div>
                    );
                  })}
                {others.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="realm-field-label">{changed.some((field) => field.state === 'conflict') ? t.otherFields : campaign}</h3>
                    <div className="realm-surface realm-list-rule px-4">
                      {others.map((field) => (
                        <details key={fieldKey(target, field)} className="realm-catalog__field">
                          <summary>
                            <span className="min-w-0 flex-1 text-fg-secondary">{fieldLabel(field.path, dictionary)}</span>
                            <span className="min-w-0 flex-1 text-fg">{stateText(field)}</span>
                            <Icon name="chevron-down" className="shrink-0 text-fg-secondary" />
                          </summary>
                          {values(field)}
                        </details>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
      </div>
    </Dialog>
  );
}
