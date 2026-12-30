/**
 * Writing in the planning (redesign, plan
 * 20261230_plan_redesign_foundation.md): a folder with its day and picture,
 * and an entry with its text, each as a page of its own.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Artwork from '../base/Artwork';
import Button from '../base/Button';
import { later } from '../base/Later';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import WorldPicker from '../world/WorldPicker';
import type { useWorldGraph } from '../world/useWorldGraph';
import type { PlanEditor } from './LivePlanText';
import '../../i18n/parts/base';
import '../../i18n/parts/campaignWizard';
import '../../i18n/parts/codex';
import '../../i18n/parts/planning';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { BANNER_PRESETS, campaignBanner } from '../../lib/art';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { Identity } from '../../lib/crypto/identity';
import { emptyPlanDoc, type PlanDoc } from '../../lib/planning/doc';
import { PLAN_ENTRY_TYPES, PLAN_LIMITS, endSort, isPlanDate, sortBetween, type PlanEntryPayload, type PlanEntryType, type PlanFolderPayload } from '../../lib/planning/entry';
import type { LiveSession } from '../../lib/planning/liveSave';
import type { OpenPlanEntry, OpenPlanFolder } from '../../lib/planning/store';
import '../../styles/campaign.css';
import '../../styles/writing.css';

const PlanTextEditor = later(() => import('./PlanTextEditor'), { spinner: true });
const LivePlanText = later(() => import('./LivePlanText'), { spinner: true });

type Dictionary = TranslationDictionary;
/** The day here, not in Greenwich */
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/** The page of a form: the way out, what it is, its fields and the painted button */
function FormPage({ title, about, cancel, save, busy, error, onCancel, onSubmit, children }: { title: string; about?: string; cancel: string; save: string; busy: boolean; error: string | null; onCancel: () => void; onSubmit: () => void; children: ReactNode }) {
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    top.current?.closest('form')?.scrollIntoView({ block: 'start' });
    top.current?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      className="scroll-mt-24 space-y-8"
      data-own-head
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <header className="realm-on-picture space-y-1">
        <Button type="button" variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={onCancel} disabled={busy}>
          {cancel}
        </Button>
        <h1 ref={top} tabIndex={-1} className="realm-module-header__title">
          {title}
        </h1>
        {about && <p>{about}</p>}
      </header>
      <div className="max-w-3xl space-y-6">
        {children}
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" variant="primary" busy={busy} className="max-sm:w-full">
          {save}
        </Button>
      </div>
    </form>
  );
}

interface FolderFormProps {
  kind: 'folder';
  dictionary: Dictionary;
  folder: OpenPlanFolder | null;
  /** A new folder starts as a session, or as a collection */
  dated: boolean;
  folders: OpenPlanFolder[];
  onCancel: () => void;
  onSave: (payload: PlanFolderPayload) => Promise<void>;
}

function FolderForm(props: FolderFormProps) {
  const t = props.dictionary.planning;
  const names = props.dictionary.campaignWizard.fields.bannerPresetNames;
  const previous = props.folder?.payload;
  const [title, setTitle] = useState(previous?.title ?? '');
  const [dated, setDated] = useState(previous ? previous.plannedDate !== null : props.dated);
  const [date, setDate] = useState(previous?.plannedDate ?? today());
  const [picture, setPicture] = useState(previous?.picture ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!title.trim()) return setError(t.titleRequired);
    if (dated && !isPlanDate(date)) return setError(t.dateInvalid);
    setBusy(true);
    setError(null);
    const last = props.folders.reduce<number | null>((max, folder) => (max === null ? folder.payload.sort : Math.max(max, folder.payload.sort)), null);
    try {
      await props.onSave({ v: 1, title: title.trim(), plannedDate: dated ? date : null, sort: previous?.sort ?? sortBetween(last, null), ...(picture ? { picture } : {}) });
    } catch (err) {
      console.error('[planning] Saving a folder failed:', err);
      setError(err instanceof ContentRequestError && err.status === 409 ? t.conflict : t.saveFailed);
      setBusy(false);
    }
  };

  return (
    <FormPage title={props.folder ? t.editFolder : t.newFolder} about={previous?.title} cancel={t.cancel} save={t.save} busy={busy} error={error} onCancel={props.onCancel} onSubmit={() => void submit()}>
      <TextField label={t.folderTitle} value={title} onChange={setTitle} maxLength={PLAN_LIMITS.title} required placeholder={t.folderTitlePlaceholder} />
      <Toggle checked={dated} onChange={setDated} label={t.folderDated} description={t.datedHint} />
      {dated && (
        <label className="block space-y-1.5">
          <span className="realm-field-label">{t.folderDate}</span>
          <input type="date" className="realm-input max-w-60" value={date} onChange={(event) => setDate(event.target.value)} required />
        </label>
      )}
      <fieldset>
        <legend className="realm-field-label mb-2">{t.folderPicture}</legend>
        <div className="realm-plan-pictures">
          {[null, ...BANNER_PRESETS].map((id) => (
            <label key={id ?? ''}>
              <input type="radio" name="plan-picture" className="sr-only" checked={campaignBanner(picture) === id} onChange={() => setPicture(id)} />
              <span className="realm-plan-pictures__view">{id && <Artwork id={id} sizes="12rem" className="absolute inset-0 h-full w-full object-cover" />}</span>
              <span>{id ? names[id] : t.noPicture}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </FormPage>
  );
}

interface EntryFormProps {
  kind: 'entry';
  dictionary: Dictionary;
  entry: OpenPlanEntry | null;
  folderId: string;
  folders: OpenPlanFolder[];
  entries: OpenPlanEntry[];
  encounters: { id: string; name: string }[];
  world: ReturnType<typeof useWorldGraph>;
  create: { campaignId: string; keys: CampaignKeys; identity: Identity };
  userId: string;
  editors: PlanEditor[];
  onCancel: () => void;
  onSave: (payload: PlanEntryPayload, id: string, live: LiveSession | null) => Promise<void>;
}

function EntryForm(props: EntryFormProps) {
  const { dictionary } = props;
  // New entries get their id now, so their text can link to their own sections
  const [entryId] = useState(() => props.entry?.id ?? uuidV7());
  const t = dictionary.planning;
  const previous = props.entry?.payload;
  const [title, setTitle] = useState(previous?.title ?? '');
  const [type, setType] = useState<PlanEntryType>(previous?.type ?? 'scene');
  const [folderId, setFolderId] = useState(previous?.folderId ?? props.folderId);
  const [encounterId, setEncounterId] = useState(previous?.encounterId ?? '');
  const [placeId, setPlaceId] = useState<string | null>(previous?.placeId ?? null);
  const [doc, setDoc] = useState<PlanDoc>(previous?.doc ?? emptyPlanDoc());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Changes of others may still arrive while the form waits to save
  const docRef = useRef(doc);
  const changeDoc = useCallback((next: PlanDoc) => {
    docRef.current = next;
    setDoc(next);
  }, []);
  const sessionRef = useRef<LiveSession | null>(null);
  const onSession = useCallback((session: LiveSession | null) => {
    sessionRef.current = session;
  }, []);
  // Stored entries with the DM key are edited live (phase R)
  const live = props.entry !== null && Boolean(props.create.keys.keys.dm);

  const submit = async () => {
    if (!title.trim()) return setError(t.titleRequired);
    setBusy(true);
    setError(null);
    const target = props.entries.filter((entry) => entry.payload.folderId === folderId && entry.id !== props.entry?.id);
    const sort = previous && previous.folderId === folderId ? previous.sort : endSort(target);
    try {
      const session = sessionRef.current;
      if ((await session?.settle()) === 'waiting') {
        setError(t.saveFailed);
        setBusy(false);
        return;
      }
      await props.onSave({
        v: 1,
        folderId,
        sort,
        type,
        title: title.trim(),
        doc: docRef.current,
        done: previous?.done ?? [],
        played: previous?.played ?? false,
        encounterId: encounterId || null,
        placeId,
      }, entryId, session);
    } catch (err) {
      console.error('[planning] Saving an entry failed:', err);
      setError(err instanceof ContentRequestError && err.status === 409 ? t.conflict : t.saveFailed);
      setBusy(false);
    }
  };

  const about = props.folders.find((folder) => folder.id === folderId)?.payload.title;
  const withEncounter = props.encounters.length > 0 && type === 'encounter';
  return (
    <FormPage title={props.entry ? t.editEntry : t.newEntryTitle} about={about} cancel={t.cancel} save={t.save} busy={busy} error={error} onCancel={props.onCancel} onSubmit={() => void submit()}>
      <TextField label={t.entryTitle} value={title} onChange={setTitle} maxLength={PLAN_LIMITS.title} required />
      <div className="space-y-1.5">
        <p className="realm-field-label" aria-hidden="true">
          {t.entryType}
        </p>
        <SegmentedControl label={t.entryType} value={type} options={PLAN_ENTRY_TYPES.map((value) => ({ value, label: t.types[value] }))} onChange={setType} className="realm-segmented--filter realm-plan-types" />
      </div>
      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        <WorldPicker
          label={t.place}
          graph={props.world.graph}
          value={placeId}
          onChange={setPlaceId}
          kind="any"
          labels={dictionary.world}
          types={dictionary.codex.types}
          create={{ ...props.create, onCreated: props.world.reload }}
        />
        {props.folders.length > 1 && <SelectField label={t.folder} value={folderId} options={props.folders.map((folder) => ({ value: folder.id, label: folder.payload.title }))} onChange={setFolderId} />}
        {(withEncounter || encounterId) && (
          <SelectField
            label={t.encounter}
            value={encounterId}
            options={[{ value: '', label: t.noEncounter }, ...props.encounters.map((item) => ({ value: item.id, label: item.name })), ...(encounterId && !props.encounters.some((item) => item.id === encounterId) ? [{ value: encounterId, label: t.encounterMissing }] : [])]}
            onChange={setEncounterId}
          />
        )}
      </div>
      {live ? (
        <LivePlanText
          campaignId={props.create.campaignId}
          entryId={entryId}
          keys={props.create.keys}
          userId={props.userId}
          editors={props.editors}
          liveLabels={t.live}
          revision={props.entry?.handle.revision ?? 0}
          onSession={onSession}
          initial={doc}
          onChange={changeDoc}
          entries={props.entries}
          selfId={entryId}
          labels={t.editor}
          tableLabels={dictionary.ui.tables}
          clearLabel={t.clearSearch}
          placeholder={t.editor.placeholder}
        />
      ) : (
        <PlanTextEditor initial={doc} onChange={changeDoc} entries={props.entries} selfId={entryId} labels={t.editor} tableLabels={dictionary.ui.tables} clearLabel={t.clearSearch} placeholder={t.editor.placeholder} />
      )}
    </FormPage>
  );
}

/** One of the two forms; both load together, when someone writes */
export default function PlanForms(props: FolderFormProps | EntryFormProps) {
  return props.kind === 'folder' ? <FolderForm {...props} /> : <EntryForm {...props} />;
}
