/**
 * Copying a catalog entry into another campaign and transferring
 * corrections between its copies (plan sections 7.3 and 7.7, phase 11c).
 * Only the creator's own copies take part; read-only player entries never
 * reach this panel.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import { fieldLabel } from '../content/fieldLabels';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import { isCampaignDm } from '../../lib/rbac';
import { ContentRequestError, ContentSaveError, fetchContentRevisions, openContentRevision, saveCampaignContent, type ContentHandle } from '../../lib/campaignContent/client';
import { loadCampaignLibrary, saveWithRetry, updateRulesetManifest, type CampaignLibrary } from '../../lib/campaignContent/library';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { FieldPath, FieldValue } from '../../lib/campaignContent/diff';
import type { CatalogEntry, CatalogGroup } from '../../lib/catalog/model';
import type { CampaignSource, CatalogCampaign } from '../../lib/catalog/sync';
import { applyFields, planCopy, planTransfer, type CopyRow, type PlannedField } from '../../lib/catalog/transfer';
import type { CampaignContentKind, CampaignContentVisibility } from '../../types/database.types';
import { showToast } from '../../lib/ui/toast';

interface ReusePanelProps {
  group: CatalogGroup;
  dictionary: TranslationDictionary;
  identity: Identity;
  campaigns: readonly CatalogCampaign[];
  sources: Map<string, CampaignSource>;
  campaignTitles: Map<string, string>;
  valueText: (value: FieldValue | undefined, path: FieldPath) => string;
  /** Called after content was saved, so the catalog syncs again */
  onChanged: () => void;
}

/** A decrypted row with what saving needs */
interface LibraryRow {
  id: string;
  kind: Exclude<CampaignContentKind, 'ruleset'>;
  visibility: CampaignContentVisibility;
  payload: CopyRow['payload'];
  handle: ContentHandle;
}

const rowsOf = (library: CampaignLibrary): LibraryRow[] => [
  ...library.entries.map((entry) => ({ id: entry.id, kind: entry.kind as LibraryRow['kind'], visibility: entry.visibility, payload: entry.payload as unknown as CopyRow['payload'], handle: entry.handle })),
  ...library.notes.map((note) => ({ id: note.id, kind: 'note' as const, visibility: note.visibility, payload: note.payload as unknown as CopyRow['payload'], handle: note.handle })),
];

const comparable = (payload: object): Record<string, unknown> => Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'v' && key !== 'lineageId'));

function failureText(err: unknown, campaign: string, dictionary: TranslationDictionary): string {
  const t = dictionary.catalog.reuse;
  let reason = t.reasons.failed;
  if (err instanceof ContentSaveError && err.code === 'invalid-payload') reason = t.reasons.invalid;
  else if (err instanceof ContentRequestError) reason = err.status === 409 ? t.reasons.conflict : err.status === 413 ? t.reasons.quota : err.message || t.reasons.failed;
  return formatMessage(t.resultFailed, { campaign, reason });
}

export default function ReusePanel({ group, dictionary, identity, campaigns, sources, campaignTitles, valueText, onChanged }: ReusePanelProps) {
  const own = group.members.filter((member) => !member.readonly && sources.get(member.campaignId)?.campaign && isCampaignDm(sources.get(member.campaignId)?.campaign.role));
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
  const title = (campaignId: string) => campaignTitles.get(campaignId) ?? '';
  const memberLabel = (member: CatalogEntry) => `${title(member.campaignId)} · ${formatMessage(dictionary.catalog.detail.revision, { revision: member.revision })}`;

  if (own.length === 0) return null;
  return (
    <div className="space-y-5">
      <CopySection {...{ group, dictionary, identity, campaigns, sources, own, library, title, memberLabel, onChanged }} />
      {own.length > 1 && <TransferSection {...{ dictionary, identity, sources, own, library, title, memberLabel, valueText, onChanged }} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Copying
// ---------------------------------------------------------------------------

interface SectionProps {
  dictionary: TranslationDictionary;
  identity: Identity;
  sources: Map<string, CampaignSource>;
  own: CatalogEntry[];
  library: (campaignId: string) => Promise<CampaignLibrary>;
  title: (campaignId: string) => string;
  memberLabel: (member: CatalogEntry) => string;
  onChanged: () => void;
}

function CopySection({ group, dictionary, identity, campaigns, sources, own, library, title, memberLabel, onChanged }: SectionProps & { group: CatalogGroup; campaigns: readonly CatalogCampaign[] }) {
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
      const records = sources.get(member.campaignId)?.records ?? [];
      const sourceRows: CopyRow[] = rowsOf(from).map((row) => ({ ...row, creatorId: records.find((record) => record.id === row.id)?.creatorId ?? null }));
      const targetRows = rowsOf(to).map((row) => ({ id: row.id, kind: row.kind, lineageId: row.payload.lineageId, revision: row.handle.revision }));
      const plan = planCopy(member.contentId, sourceRows, targetRows, identity.userId, () => uuidV7());
      if (!plan.ok) {
        const text = plan.reason === 'foreign-dependency' ? formatMessage(t.copyForeign, { names: plan.names.join(', ') }) : plan.reason === 'already-there' ? t.copyAlready : t.copyMissing;
        setMessage({ tone: 'warning', text });
        return;
      }
      total = plan.steps.length;
      const keys = sources.get(target)?.keys;
      if (!keys) throw new Error('campaign keys missing');
      for (const step of plan.steps) {
        await saveWithRetry(() => saveCampaignContent({ campaignId: target, kind: step.kind, visibility: step.visibility, payload: step.payload, id: step.newId }, keys, identity));
        done += 1;
      }
      // A copied SRD variant takes the place of its original, unless the target already has a variant there
      const variants = Object.entries(plan.variants).filter(([key]) => !Object.hasOwn(to.ruleset.manifest.overrides, key));
      if (variants.length > 0) {
        await updateRulesetManifest(target, keys, identity, to.ruleset, (manifest) => ({
          ...manifest,
          overrides: { ...Object.fromEntries(variants), ...manifest.overrides },
        }));
      }
      showToast(formatMessage(t.copied, { campaign: title(target), count: total }));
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
    <section className="space-y-3 rounded-lg border border-line-subtle bg-surface p-4">
      <h3 className="flex items-center gap-2 text-xs font-semibold text-heading">
        <Icon name="copy" className="text-accent" />
        {t.copyHeading}
      </h3>
      <p className="text-2xs text-fg-muted">{t.copyIntro}</p>
      {targets.length === 0 ? (
        <p className="text-xs text-fg-muted">{t.noTargets}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          {own.length > 1 ? (
            <SelectField label={t.copySource} value={sourceId} onChange={setSourceId} options={own.map((member) => ({ value: member.contentId, label: memberLabel(member) }))} />
          ) : (
            <p className="text-xs text-fg-secondary sm:self-center">{memberLabel(own[0])}</p>
          )}
          <SelectField label={t.copyTarget} value={target} onChange={setTargetId} options={targets.map((campaign) => ({ value: campaign.id, label: campaign.title }))} />
          <Button size="sm" icon="copy" busy={busy} disabled={busy || !target} onClick={() => void copy()}>
            {t.copyButton}
          </Button>
        </div>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </section>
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

function TransferSection({ dictionary, identity, sources, own, library, title, memberLabel, valueText, onChanged }: SectionProps & { valueText: ReusePanelProps['valueText'] }) {
  const t = dictionary.catalog.reuse;
  const [sourceId, setSourceId] = useState(own[0].contentId);
  const [state, setState] = useState<BaseState>({ kind: 'loading' });
  const [base, setBase] = useState<number | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ summary: string; lines: { ok: boolean; text: string }[] } | null>(null);
  const member = own.find((candidate) => candidate.contentId === sourceId) ?? own[0];

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    const load = async () => {
      const from = await library(member.campaignId);
      const current = rowsOf(from).find((row) => row.id === member.contentId);
      if (!current) throw new Error('source row missing');
      const records = await fetchContentRevisions(member.campaignId, member.contentId);
      const opened = await Promise.all(records.map((record) => openContentRevision(record, current.handle)));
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
  const chosen = (target: TargetPlan) => target.fields.filter((field) => field.state === 'apply' || (field.state === 'conflict' && taken.has(fieldKey(target, field))));
  const selected = plans.filter((target) => target.row && !excluded.has(target.member.contentId) && chosen(target).length > 0);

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
        const payload = applyFields(row.payload, chosen(target).map((field) => ({ path: field.path, value: field.after })));
        const handle = await saveWithRetry(() => saveCampaignContent({ campaignId: target.member.campaignId, kind: row.kind, visibility: row.visibility, payload, previous: row.handle }, keys, identity));
        done += 1;
        lines.push({ ok: true, text: formatMessage(t.resultSaved, { campaign, revision: handle.revision }) });
      } catch (err) {
        console.error('[catalog] Transferring a correction failed:', err);
        lines.push({ ok: false, text: failureText(err, campaign, dictionary) });
      }
    }
    setResults({ summary: formatMessage(t.transferResult, { done, total: selected.length }), lines });
    setBusy(false);
    setTaken(new Set());
    if (done > 0) onChanged();
  };

  const STATE_TAG = { apply: 'success', same: 'neutral', conflict: 'warning', blocked: 'danger' } as const;

  return (
    <section className="space-y-3 rounded-lg border border-line-subtle bg-surface p-4">
      <h3 className="flex items-center gap-2 text-xs font-semibold text-heading">
        <Icon name="files" className="text-accent" />
        {t.transferHeading}
      </h3>
      <p className="text-2xs text-fg-muted">{t.transferIntro}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={t.transferSource}
          value={member.contentId}
          onChange={(value) => {
            setSourceId(value);
            setResults(null);
          }} options={own.map((candidate) => ({ value: candidate.contentId, label: memberLabel(candidate) }))} />
        {state.kind === 'ready' && state.versions.length > 0 && base !== null && (
          <SelectField
            label={t.transferBase}
            value={String(base)}
            onChange={(value) => setBase(Number(value))}
            options={state.versions.map((version) => ({ value: String(version.revision), label: formatMessage(t.transferBaseOption, { revision: version.revision }) }))}
          />
        )}
      </div>
      {state.kind === 'loading' && (
        <p className="flex items-center gap-2 text-xs text-fg-muted">
          <Icon name="loader" className="animate-spin text-accent" />
          {t.loadingVersions}
        </p>
      )}
      {state.kind === 'failed' && <Alert tone="danger">{dictionary.catalog.loadFailed}</Alert>}
      {state.kind === 'ready' && state.versions.length === 0 && <p className="text-xs text-fg-muted">{t.noBase}</p>}
      {state.kind === 'ready' && base !== null && plans.length > 0 && plans.every((target) => target.row && target.fields.length === 0) && <p className="text-xs text-fg-muted">{t.noChanges}</p>}

      {plans.some((target) => target.fields.length > 0 || !target.row) && (
        <div className="space-y-4">
          {plans.map((target) => {
            const campaign = title(target.member.campaignId);
            if (!target.row) {
              return (
                <p key={target.member.contentId} className="text-xs text-fg-muted">
                  {campaign}: {t.targetUnavailable}
                </p>
              );
            }
            const open = target.fields.filter((field) => field.state !== 'same');
            return (
              <div key={target.member.contentId} className="space-y-2">
                {open.length === 0 ? (
                  <p className="text-xs text-fg-muted">
                    <span className="font-medium text-fg">{campaign}</span>: {t.nothingToDo}
                  </p>
                ) : (
                  <>
                    <Checkbox
                      label={formatMessage(t.includeTarget, { campaign })}
                      checked={!excluded.has(target.member.contentId)}
                      onChange={(checked) =>
                        setExcluded((current) => {
                          const next = new Set(current);
                          if (checked) next.delete(target.member.contentId);
                          else next.add(target.member.contentId);
                          return next;
                        })
                      }
                    />
                    <div className="overflow-x-auto rounded-lg border border-line-subtle">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-surface-sunken text-fg-muted">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.field}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.before}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.after}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.there}</th>
                            <th scope="col" className="px-3 py-2 font-semibold"><span className="sr-only">{t.states.apply}</span></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-subtle">
                          {open.map((field) => {
                            const key = fieldKey(target, field);
                            return (
                              <tr key={key} className="align-top">
                                <th scope="row" className="px-3 py-2 font-medium text-fg-secondary">{fieldLabel(field.path, dictionary)}</th>
                                <td className="whitespace-pre-line px-3 py-2 text-fg-muted">{valueText(field.before, field.path) || dictionary.contentHistory.emptyValue}</td>
                                <td className="whitespace-pre-line px-3 py-2 text-fg">{valueText(field.after, field.path) || dictionary.contentHistory.emptyValue}</td>
                                <td className="whitespace-pre-line px-3 py-2 text-fg-secondary">{valueText(field.target, field.path) || dictionary.contentHistory.emptyValue}</td>
                                <td className="space-y-1.5 px-3 py-2">
                                  <Tag variant={STATE_TAG[field.state]}>{t.states[field.state]}</Tag>
                                  {field.state === 'conflict' && (
                                    <Checkbox
                                      label={t.takeConflict}
                                      checked={taken.has(key)}
                                      onChange={(checked) =>
                                        setTaken((current) => {
                                          const next = new Set(current);
                                          if (checked) next.add(key);
                                          else next.delete(key);
                                          return next;
                                        })
                                      }
                                    />
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })}
          {plans.some((target) => target.fields.some((field) => field.state !== 'same')) && (
            <Button size="sm" icon="files" busy={busy} disabled={busy || selected.length === 0} onClick={() => void transfer()}>
              {t.transferButton}
            </Button>
          )}
        </div>
      )}
      {results && (
        <Alert tone={results.lines.every((line) => line.ok) ? 'success' : 'warning'}>
          <p>{results.summary}</p>
          <ul className="mt-1 list-disc pl-5">
            {results.lines.map((line) => (
              <li key={line.text}>{line.text}</li>
            ))}
          </ul>
        </Alert>
      )}
    </section>
  );
}
