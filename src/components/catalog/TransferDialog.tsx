/**
 * Transferring corrections between the copies of a catalog entry (plan
 * section 7.7, phase 11c): what changed between two versions of one copy
 * goes to the others; where a field was changed there as well, the member
 * decides.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import { PlaceholderRows } from '../base/Placeholder';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import FactRows from '../content/FactRows';
import { fieldLabel } from '../content/fieldLabels';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import { fetchContentRevisions, openContentRevision, saveCampaignContent } from '../../lib/campaignContent/client';
import type { FieldPath, FieldValue } from '../../lib/campaignContent/diff';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import { saveWithRetry } from '../../lib/campaignContent/library';
import { rowsOf, type LibraryRow } from '../../lib/catalog/copy';
import type { CatalogEntry } from '../../lib/catalog/model';
import { applyFields, planTransfer, type PlannedField } from '../../lib/catalog/transfer';
import { formatMessage } from '../../lib/ui/format';
import { failureText, useLibraries, versionLabel, type ReuseProps } from './reuse';

const comparable = (payload: object): Record<string, unknown> => Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'v' && key !== 'lineageId'));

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

interface TransferDialogProps extends ReuseProps {
  valueText: (value: FieldValue | undefined, path: FieldPath) => string;
}

/** What happens to a field that was changed there as well */
type Conflict = 'keep' | 'take' | 'adjust';

export default function TransferDialog({ dictionary, identity, name, sources, own, campaignTitles, valueText, onChanged, onClose }: TransferDialogProps) {
  const t = dictionary.catalog.reuse;
  const empty = dictionary.contentHistory.emptyValue;
  const library = useLibraries(sources, identity);
  const title = (campaignId: string) => campaignTitles.get(campaignId) ?? '';
  const [sourceId, setSourceId] = useState(own[0].contentId);
  const [state, setState] = useState<BaseState>({ kind: 'loading' });
  const [base, setBase] = useState<number | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  /** By field key; without an entry the field stays as it is there */
  const [conflicts, setConflicts] = useState<Map<string, Conflict>>(new Map());
  /** The text to store for conflicts adjusted by hand, by field key */
  const [manual, setManual] = useState<Map<string, string>>(new Map());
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

  const startText = (field: PlannedField) => String(field.target ?? field.after ?? '');
  const fieldKey = (target: TargetPlan, field: PlannedField) => `${target.member.contentId}:${field.path.join('/')}`;
  const chosen = (target: TargetPlan): { path: FieldPath; value: FieldValue | undefined }[] =>
    target.fields.flatMap((field) => {
      const key = fieldKey(target, field);
      if (field.state === 'apply') return [{ path: field.path, value: field.after }];
      if (field.state !== 'conflict') return [];
      const choice = conflicts.get(key);
      if (choice === 'adjust') return [{ path: field.path, value: manual.get(key) ?? startText(field) }];
      return choice === 'take' ? [{ path: field.path, value: field.after }] : [];
    });
  /** Only texts can be adjusted by hand; other values are kept or taken over */
  const editable = (field: PlannedField) => typeof (field.target ?? field.after) === 'string' && (field.after === undefined || typeof field.after === 'string');
  const selected = plans.filter((target) => target.row && !excluded.has(target.member.contentId) && chosen(target).length > 0);

  const transfer = async () => {
    setBusy(true);
    setResults(null);
    const lines: { ok: boolean; text: string }[] = [];
    let done = 0;
    // One campaign after another; a failure doesn't stop the others
    for (const target of selected) {
      const row = target.row as LibraryRow;
      const campaign = title(target.member.campaignId);
      const keys = sources.get(target.member.campaignId)?.keys;
      try {
        if (!keys) throw new Error('campaign keys missing');
        const payload = applyFields(row.payload, chosen(target));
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
    setConflicts(new Map());
    setManual(new Map());
    if (done > 0) onChanged();
  };

  const change = (key: string, choice: Conflict) => setConflicts((current) => new Map(current).set(key, choice));
  const include = (contentId: string, on: boolean) =>
    setExcluded((current) => {
      const next = new Set(current);
      if (on) next.delete(contentId);
      else next.add(contentId);
      return next;
    });
  const conflictField = (target: TargetPlan, field: PlannedField) => {
    const key = fieldKey(target, field);
    const choice = conflicts.get(key) ?? 'keep';
    const options: Conflict[] = editable(field) ? ['keep', 'take', 'adjust'] : ['keep', 'take'];
    return (
      <div key={key} className="space-y-3">
        <h4 className="realm-field-label">{fieldLabel(field.path, dictionary)}</h4>
        <FactRows rows={[[t.before, valueText(field.before, field.path) || empty], [t.after, valueText(field.after, field.path) || empty], [t.there, valueText(field.target, field.path) || empty]]} />
        <ChoiceRows<Conflict>
          label={t.states.conflict}
          value={choice}
          onChange={(value) => change(key, value)}
          options={options.map((value) => ({ value, label: { keep: t.keepConflict, take: t.takeConflict, adjust: t.adjustConflict }[value] }))}
        />
        {choice === 'adjust' && (
          <TextField label={t.adjustedValue} value={manual.get(key) ?? startText(field)} rows={startText(field).length > 30 ? 3 : undefined} onChange={(value) => setManual((current) => new Map(current).set(key, value))} />
        )}
      </div>
    );
  };
  const stateText = (field: PlannedField) => (field.state === 'blocked' && field.after === undefined ? t.staysClosed : t.states[field.state]);
  const targetPart = (target: TargetPlan) => {
    const campaign = title(target.member.campaignId);
    if (!target.row) return <p className="text-sm text-fg-secondary">{formatMessage(t.targetUnavailable, { campaign })}</p>;
    if (target.fields.every((field) => field.state === 'same')) return <p className="text-sm text-fg-secondary">{formatMessage(t.nothingToDo, { campaign })}</p>;
    const included = !excluded.has(target.member.contentId);
    const others = target.fields.filter((field) => field.state !== 'conflict');
    return (
      <>
        <div className="realm-surface px-4 py-3">
          <Checkbox label={formatMessage(t.includeTarget, { campaign })} checked={included} onChange={(on) => include(target.member.contentId, on)} />
        </div>
        {included && target.fields.filter((field) => field.state === 'conflict').map((field) => conflictField(target, field))}
        {included && others.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="realm-field-label">{others.length === target.fields.length ? t.fields : t.otherFields}</h4>
            <FactRows
              rows={others.map((field) => [
                fieldLabel(field.path, dictionary),
                <>
                  {stateText(field)}
                  {field.state === 'apply' && <span className="line-clamp-3 whitespace-pre-line text-2xs font-normal text-fg-secondary">{valueText(field.after, field.path) || empty}</span>}
                </>,
              ])}
            />
          </div>
        )}
      </>
    );
  };
  const versions = state.kind === 'ready' ? state.versions : [];
  const unchanged = plans.length > 0 && plans.every((target) => target.row && target.fields.length === 0);

  return (
    <Dialog
      open
      size="sm"
      title={t.transferHeading}
      description={name}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        plans.some((target) => target.fields.some((field) => field.state === 'apply' || field.state === 'conflict')) && (
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {dictionary.ui.cancel}
            </Button>
            <Button variant="primary" busy={busy} disabled={busy || selected.length === 0} onClick={() => void transfer()}>
              {t.transferButton}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        <p className="text-xs text-fg-secondary">{t.transferIntro}</p>
        <SelectField
          label={t.transferSource}
          value={member.contentId}
          onChange={(value) => {
            setSourceId(value);
            setResults(null);
          }}
          options={own.map((candidate) => ({ value: candidate.contentId, label: versionLabel(candidate, campaignTitles, dictionary) }))}
        />
        {versions.length > 0 && base !== null && (
          <SelectField label={t.transferBase} value={String(base)} onChange={(value) => setBase(Number(value))} options={versions.map((version) => ({ value: String(version.revision), label: formatMessage(t.transferBaseOption, { revision: version.revision }) }))} />
        )}
        {state.kind === 'loading' && (
          <div role="status">
            <span className="sr-only">{t.loadingVersions}</span>
            <PlaceholderRows count={3} className="h-12" />
          </div>
        )}
        {state.kind === 'failed' && <Alert tone="danger">{t.versionsFailed}</Alert>}
        {state.kind === 'ready' && versions.length === 0 && <p className="text-sm">{t.noBase}</p>}
        {unchanged && <p className="text-sm">{t.noChanges}</p>}
        {!unchanged &&
          plans.map((target) => (
            <section key={target.member.contentId} className="space-y-4" aria-label={title(target.member.campaignId)}>
              {targetPart(target)}
            </section>
          ))}
        {results && (
          <Alert tone={results.lines.every((line) => line.ok) ? 'success' : 'warning'}>
            <p>{results.summary}</p>
            <ul className="mt-1">
              {results.lines.map((line) => (
                <li key={line.text}>{line.text}</li>
              ))}
            </ul>
          </Alert>
        )}
      </div>
    </Dialog>
  );
}
