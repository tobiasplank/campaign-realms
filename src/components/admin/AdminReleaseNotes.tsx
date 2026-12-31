/**
 * Admin area: release notes (plan 20261221_plan_next_stage/01_versioning.md,
 * phase 3; redesign, stage 11). Admins check the proposals a build brings, change or write notes
 * in both languages and publish them, one by one, several at once or all; members see nothing before that. A
 * screenshot is cut to its visible part before the upload, and both previews
 * show it while the frame moves (plan 04, section 11: FB-14). Wide screens show
 * the form beside the previews, phones one part after the other.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Artwork from '../base/Artwork';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ConfirmDialog from '../base/ConfirmDialog';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import OptionCard from '../base/OptionCard';
import { LoadingNote, PlaceholderRows } from '../base/Placeholder';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tabs from '../base/Tabs';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import NoteCard from '../releases/NoteCard';
import NoteView from '../releases/NoteView';
import { getTranslations, translate, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import '../../i18n/parts/base';
import '../../i18n/parts/imageUpload';
import '../../i18n/parts/versions';
import { fetchWire } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { arr, bool, int, looseObject, narrowed, nullable, obj, str, type Parser } from '../../lib/api/wire';
import { ART_CATALOG, artFor, isArtId, type ArtId } from '../../lib/art';
import { compressCropToWebP } from '../../lib/images/compressor';
import { defaultCrop, IMAGE_USE_ASPECTS, type ImageCrops } from '../../lib/images/crop';
import { areaKey, placeLabel, RELEASE_AREAS } from '../../lib/releases/areas';
import {
  ALT_MAX,
  DETAILS_MAX,
  imageFor,
  missingParts,
  newNoteId,
  parseNoteContent,
  pendingContent,
  POINT_MAX,
  POINTS_MAX,
  RELEASE_AUDIENCES,
  slideFor,
  TITLE_MAX,
  type AdminNote,
  type LocalizedText,
  type NoteContent,
} from '../../lib/releases/notes';
import { compareLabels } from '../../lib/ui/collate';
import { counted } from '../../lib/ui/counted';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { PLACE_TOASTS, showFailure, showToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { versionLabel } from '../../lib/versions/display';
import '../../styles/admin.css';
import '../../styles/releases.css';
import AdminPlace from './AdminPlace';
import AdminQuestion from './AdminQuestion';
import { useUnsaved } from './useUnsaved';
import { useWide } from './useWide';

const ImageCropEditor = later(() => import('../base/ImageCropEditor'), { spinner: true });

type Labels = ReturnType<typeof getTranslations>['versions']['notes'];

const LANGUAGES = ['de', 'en'] as const satisfies readonly Locale[];
const URL = '/api/admin/releases';
const SCREENSHOT_WIDTH = 1600;
/** The previews follow the frame after this pause */
const PREVIEW_MS = 120;
const ART_IDS = Object.keys(ART_CATALOG).filter((id): id is ArtId => isArtId(id) && !id.endsWith('-light') && artFor(id) !== null);

const contentWire = (draft: boolean) => nullable(narrowed((value) => parseNoteContent(value, { draft })));
const noteWire: Parser<AdminNote> = obj({ id: str, revision: int, proposal: contentWire(false), draft: contentWire(true), published: contentWire(false), online: bool });
const publishWire = looseObject({ notes: arr(noteWire), failed: arr(obj({ id: str, error: str })) });
const listWire = looseObject({ notes: arr(noteWire), versions: arr(str) });

const toError = (status: number, message: string | undefined) => (message ? new ServerMessageError(message, status) : new Error('release notes'));
const send = <T,>(url: string, init: RequestInit | undefined, wire: Parser<T>) => fetchWire(url, init, wire, toError, { requireSuccess: true });

const EMPTY_TEXT: LocalizedText = { en: '', de: '' };
const emptyNote = (): NoteContent => ({ version: null, audience: 'all', highlight: false, area: 'app', title: { ...EMPTY_TEXT }, points: [{ ...EMPTY_TEXT }] });

/** What the editor opens: the unpublished text first */
const contentOf = (note: AdminNote): NoteContent => note.draft ?? note.published ?? note.proposal ?? emptyNote();

function stateOf(note: AdminNote): keyof Labels['states'] {
  if (note.draft) return note.published ? 'changed' : 'draft';
  return note.published ? 'published' : 'proposal';
}

export default function AdminReleaseNotes({ lang }: { lang: Locale }) {
  const {
    admin,
    versions: { notes: t },
  } = getTranslations(lang);
  const [data, setData] = useState<{ notes: AdminNote[]; versions: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  /** Id of the open note, or `new` */
  const [open, setOpen] = useState<string | null>(null);
  /** Choosing several notes to publish */
  const [selecting, setSelecting] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<'all' | 'picked' | null>(null);
  /** Ids of the notes going online right now */
  const [busy, setBusy] = useState<readonly string[]>([]);
  /** Titles that could not be published */
  const [left, setLeft] = useState<readonly string[] | null>(null);
  // A message that shows already makes room for the bar
  useEffect(() => {
    if (selecting) window.dispatchEvent(new Event(PLACE_TOASTS));
  }, [selecting]);
  const problem = useRef<HTMLDivElement>(null);
  // It stands above the list, which may be scrolled far down
  useEffect(() => {
    if (left) problem.current?.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  }, [left]);
  const isSlow = useDelayedFlag(data === null && !failed);

  const load = useCallback(async () => {
    try {
      setData(await send(URL, undefined, listWire));
      setFailed(false);
    } catch (err) {
      console.error('[admin-releases] Loading the notes failed:', err);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (failed && !data)
    return (
      <Alert
        tone="danger"
        action={
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            {admin.retry}
          </Button>
        }
      >
        {t.loadFailed}
      </Alert>
    );
  if (!data) return isSlow ? <LoadingNote>{t.loading}</LoadingNote> : <PlaceholderRows count={5} className="h-16" />;

  const store = (id: string, note: AdminNote | null) => setData((before) => before && { ...before, notes: withNote(before.notes, id, note) });

  const waiting = data.notes.flatMap((note) => {
    const content = pendingContent(note);
    return content ? [{ note, missing: missingNames(content, t) }] : [];
  });
  const ready = waiting.filter(({ missing }) => missing.length === 0).map(({ note }) => note);
  // Only what still waits counts as chosen
  const picked = ready.filter(({ id }) => chosen.has(id));
  const titleOf = (note: AdminNote) => contentOf(note).title[lang].trim() || t.untitled;

  const publish = async (notes: readonly AdminNote[]) => {
    setBusy(notes.map(({ id }) => id));
    setLeft(null);
    try {
      const answer = await send(URL, { method: 'PATCH', body: JSON.stringify({ notes: notes.map(({ id, revision }) => ({ id, revision })) }) }, publishWire);
      setData((before) => before && { ...before, notes: answer.notes.reduce<AdminNote[]>((all, note) => withNote(all, note.id, note), before.notes) });
      setChosen(new Set());
      if (answer.notes.length > 0) showToast(notes.length === 1 ? t.published : counted(t.many.published, answer.notes.length, lang));
      if (answer.failed.length > 0) {
        setLeft(answer.failed.flatMap(({ id }) => notes.filter((note) => note.id === id).map(titleOf)));
        void load();
      } else if (notes.length > 1) setSelecting(false);
      const [first] = answer.notes;
      // Its button is gone: the keyboard goes on at the note itself
      if (!asking && first) document.getElementById(`note-${first.id}`)?.focus({ preventScroll: true });
    } catch (err) {
      console.error('[admin-releases] Publishing notes failed:', err);
      showFailure(err, t.errors.saveFailed);
      // Some may be online already
      void load();
    } finally {
      setBusy([]);
      setAsking(null);
    }
  };

  if (open !== null)
    return (
      <NoteEditor
        key={open}
        t={t}
        lang={lang}
        note={data.notes.find((note) => note.id === open) ?? null}
        versions={data.versions}
        taken={data.notes.map((note) => note.id)}
        onBack={() => setOpen(null)}
        onStored={(note) => {
          store(note.id, note);
          setOpen(note.id);
        }}
        onRemoved={(id, note) => {
          store(id, note);
          setOpen(null);
        }}
      />
    );

  const isBusy = busy.length > 0;
  const lacking = waiting.filter(({ missing }) => missing.length > 0).map(({ note }) => note);
  const asked = asking === 'picked' ? picked : ready;
  const shown = selecting ? waiting.map(({ note }) => note) : data.notes;

  return (
    <div className="space-y-3">
      <p className="text-xs">{t.intro}</p>
      {left && (
        <div ref={problem}>
          <Alert tone="danger" title={counted(t.many.failedTitle, left.length, lang)}>
            {formatMessage(t.many.failed, { titles: new Intl.ListFormat(lang, { type: 'conjunction' }).format(left) })}
          </Alert>
        </div>
      )}
      {/* One note has its own button */}
      {(ready.length > 1 || selecting) && (
        <div className="-ml-2.5 flex flex-wrap gap-x-3">
          <Button variant="ghost" size="sm" icon={selecting ? 'close' : 'list-checks'} disabled={isBusy} onClick={() => {
              setSelecting(!selecting);
              setChosen(new Set());
            }}>
            {selecting ? t.many.done : t.many.select}
          </Button>
          {!selecting && (
            <Button variant="ghost" size="sm" icon="check" disabled={isBusy} onClick={() => setAsking('all')}>
              {formatMessage(t.many.all, { count: ready.length })}
            </Button>
          )}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="realm-surface realm-list-rule px-4" aria-label={t.list}>
          {shown.map((note) => {
            const missing = waiting.find((entry) => entry.note === note)?.missing ?? [];
            const isReady = ready.includes(note);
            const lack = missing.length > 0 && <span className="block text-2xs text-fg-secondary">{formatMessage(t.many.missing, { parts: new Intl.ListFormat(lang, { type: 'unit' }).format(missing) })}</span>;
            if (selecting)
              return (
                <li key={note.id} className="flex items-center gap-3 py-2.5">
                  {/* The whole row is its label */}
                  <Checkbox
                    className="realm-admin-pick"
                    label={titleOf(note)}
                    hideLabel
                    checked={isReady && chosen.has(note.id)}
                    disabled={!isReady || isBusy}
                    onChange={(on) => setChosen((before) => new Set(on ? [...before, note.id] : [...before].filter((id) => id !== note.id)))}
                  />
                  <NoteLine note={note} lang={lang} t={t}>
                    {lack}
                  </NoteLine>
                </li>
              );
            return (
              <li key={note.id} className="flex flex-wrap items-center gap-x-4 sm:flex-nowrap">
                <button id={`note-${note.id}`} type="button" className="flex w-full min-w-0 cursor-pointer items-center gap-4 py-2.5 text-left sm:flex-1" onClick={() => setOpen(note.id)}>
                  <NoteLine note={note} lang={lang} t={t}>
                    {lack}
                  </NoteLine>
                  <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
                </button>
                {isReady && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="-mt-1.5 mb-1.5 ml-[4.875rem] shrink-0 sm:my-0 sm:ml-0"
                    aria-label={formatMessage(t.many.publishOne, { title: titleOf(note) })}
                    busy={busy.length === 1 && busy[0] === note.id}
                    disabled={isBusy}
                    onClick={() => void publish([note])}
                  >
                    {t.publish}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {selecting ? (
        <div className="realm-admin-choice" data-keep-clear role="toolbar" aria-label={t.many.bar}>
          <p className="mr-auto text-sm font-semibold" aria-live="polite">
            {counted(t.many.selected, picked.length, lang)}
          </p>
          <Button variant="ghost" size="sm" disabled={isBusy} onClick={() => setChosen(new Set(picked.length < ready.length ? ready.map(({ id }) => id) : []))}>
            {picked.length < ready.length ? t.many.selectAll : t.many.selectNone}
          </Button>
          <Button variant="primary" className="max-sm:w-full" disabled={isBusy || picked.length === 0} onClick={() => setAsking('picked')}>
            {picked.length > 0 ? formatMessage(t.many.publish, { count: picked.length }) : t.publish}
          </Button>
        </div>
      ) : (
        <div className="realm-admin__action">
          <Button variant="primary" onClick={() => setOpen('new')}>
            {t.create}
          </Button>
        </div>
      )}
      <AdminQuestion
        open={asking !== null}
        harmless
        title={counted(t.many.ask, asked.length, lang)}
        label={formatMessage(t.many.publish, { count: asked.length })}
        cancelLabel={admin.cancel}
        closeLabel={admin.close}
        busy={isBusy}
        onConfirm={() => void publish(asked)}
        onClose={() => setAsking(null)}
      >
        <p>{t.many.askText}</p>
        {/* Many titles scroll by themselves, so the buttons stay in sight */}
        <ul className="realm-surface realm-list-rule max-h-[40dvh] overflow-y-auto px-4" aria-label={t.many.titles}>
          {asked.map((note) => (
            <li key={note.id} className="flex items-center py-2 font-serif text-base wrap-anywhere">
              {titleOf(note)}
            </li>
          ))}
        </ul>
        {asking === 'all' && lacking.length > 0 && (
          <section aria-labelledby="notes-skipped" className="space-y-1">
            <h3 id="notes-skipped" className="font-semibold">
              {t.many.skipped}
            </h3>
            <ul className="space-y-1 text-fg-secondary">
              {lacking.map((note) => (
                <li key={note.id} className="wrap-anywhere">
                  {titleOf(note)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </AdminQuestion>
    </div>
  );
}

/** Picture, title, place and state of a note */
function NoteLine({ note, lang, t, children }: { note: AdminNote; lang: Locale; t: Labels; children?: ReactNode }) {
  const content = contentOf(note);
  const state = stateOf(note);
  const image = imageFor(content.image, lang);
  return (
    <>
      <span className="realm-admin-thumb realm-painted-picture" aria-hidden="true">
        {image ? <img src={image} alt="" loading="lazy" decoding="async" /> : content.art && <Artwork id={content.art} sizes="5rem" />}
      </span>
      <span className="min-w-0 flex-1">
        <strong className="block font-serif text-lg leading-tight font-medium break-words">{content.title[lang] || t.untitled}</strong>
        <span className="block text-2xs text-fg-secondary">{`${nameOfVersion(content.version, t, lang)}, ${translate(lang, areaKey(content.area))}`}</span>
        {state === 'published' ? <span className="text-2xs">{t.states.published}</span> : <Tag variant="gold">{t.states[state]}</Tag>}
        {children}
      </span>
    </>
  );
}

/** The parts a note lacks by their names in the form */
const missingNames = (content: NoteContent, t: Labels): string[] =>
  missingParts(content).map((part) => (part.field === 'picture' ? t.fields.picture : formatMessage(t.fields[part.field], { language: t.languages[part.language] })));

const withNote = (notes: readonly AdminNote[], id: string, note: AdminNote | null): AdminNote[] =>
  [...notes.filter((entry) => entry.id !== id), ...(note ? [note] : [])].sort((a, b) => (a.id < b.id ? 1 : -1));

const nameOfVersion = (version: string | null, t: Labels, lang: Locale): string => (version ? versionLabel(version, (path, params) => translate(lang, path, params)) : t.noVersion);

interface EditorProps {
  t: Labels;
  lang: Locale;
  /** Null for a new note */
  note: AdminNote | null;
  versions: readonly string[];
  taken: readonly string[];
  onBack: () => void;
  onStored: (note: AdminNote) => void;
  onRemoved: (id: string, note: AdminNote | null) => void;
}

/** A chosen screenshot before its upload */
interface Cut {
  file: File;
  url: string;
  language: Locale;
  crops: ImageCrops<'note'>;
}

const CUT_USES = ['note'] as const;
const STEPS = ['text', 'picture', 'place', 'view'] as const;
type Step = (typeof STEPS)[number];

function NoteEditor({ t, lang, note, versions, taken, onBack, onStored, onRemoved }: EditorProps) {
  const { admin } = getTranslations(lang);
  const isWide = useWide();
  const [step, setStep] = useState<Step>('text');
  const [content, setContent] = useState<NoteContent>(() => (note ? contentOf(note) : emptyNote()));
  /** As it was opened or last saved */
  const [saved, setSaved] = useState(content);
  const [asking, setAsking] = useState<'leave' | 'remove' | null>(null);
  const [language, setLanguage] = useState<Locale>(lang);
  const [revision, setRevision] = useState(note?.revision ?? 0);
  const [busy, setBusy] = useState<'draft' | 'publish' | 'upload' | 'remove' | null>(null);
  const [cut, setCut] = useState<Cut | null>(null);
  const [cutPreview, setCutPreview] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  /** A new note gets its id with the first upload or save and keeps it */
  const id = useRef(note?.id ?? null);

  const change = (part: Partial<NoteContent>) => setContent((before) => ({ ...before, ...part }));
  const write = (text: LocalizedText | undefined, value: string): LocalizedText => ({ ...(text ?? EMPTY_TEXT), [language]: value });

  const areas = useMemo(
    () => RELEASE_AREAS.map((area) => ({ value: area, label: translate(lang, areaKey(area)) })).sort((a, b) => compareLabels(a.label, b.label, lang)),
    [lang],
  );
  const missing = missingNames(content, t);
  if (cut) missing.push(t.fields.crop);

  const ownId = (): string => (id.current ??= newNoteId(content.title.en || content.title.de, new Date().toISOString().slice(0, 10), taken) ?? newNoteId('note', new Date().toISOString().slice(0, 10), taken) ?? '');

  const save = async (action: 'draft' | 'publish') => {
    setBusy(action);
    try {
      const answer = await send(URL, { method: 'PUT', body: JSON.stringify({ id: ownId(), revision, action, content }) }, looseObject({ note: noteWire }));
      setRevision(answer.note.revision);
      setSaved(content);
      showToast(action === 'publish' ? t.published : t.savedDraft);
      onStored(answer.note);
    } catch (err) {
      console.error('[admin-releases] Saving a note failed:', err);
      showFailure(err, t.errors.saveFailed);
    } finally {
      setBusy(null);
    }
  };

  /** Opens the frame on a picture, at its top left corner like the cards show it */
  const startCut = async (picked: File) => {
    try {
      const bitmap = await createImageBitmap(picked);
      const crop = defaultCrop(bitmap.width / bitmap.height, IMAGE_USE_ASPECTS.note);
      bitmap.close();
      setCut({ file: picked, url: window.URL.createObjectURL(picked), language, crops: { note: { ...crop, x: 0, y: 0 } } });
    } catch (err) {
      console.error('[admin-releases] Opening a screenshot failed:', err);
      showToast(t.errors.invalidImage, 'danger');
    }
  };

  const cutAgain = async (address: string) => {
    try {
      const answer = await apiFetch(address);
      if (!answer.ok) throw new Error(`status ${answer.status}`);
      const blob = await answer.blob();
      await startCut(new File([blob], 'screenshot', { type: blob.type }));
    } catch (err) {
      console.error('[admin-releases] Loading a screenshot failed:', err);
      showToast(t.errors.invalidImage, 'danger');
    }
  };

  const crop = cut?.crops.note;
  const cutFile = cut?.file;
  useEffect(() => {
    if (!cutFile || !crop) {
      setCutPreview(null);
      return;
    }
    let made: string | null = null;
    let stopped = false;
    const timer = setTimeout(() => {
      compressCropToWebP(cutFile, crop, SCREENSHOT_WIDTH)
        .then((result) => {
          if (stopped) return;
          made = window.URL.createObjectURL(result);
          setCutPreview(made);
        })
        .catch((err: unknown) => console.error('[admin-releases] Previewing a screenshot failed:', err));
    }, PREVIEW_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      if (made) window.URL.revokeObjectURL(made);
    };
  }, [cutFile, crop]);

  const cutUrl = cut?.url;
  useEffect(() => (cutUrl ? () => window.URL.revokeObjectURL(cutUrl) : undefined), [cutUrl]);

  const upload = async () => {
    if (!cut || !crop) return;
    setBusy('upload');
    try {
      const form = new FormData();
      form.set('id', ownId());
      form.set('file', await compressCropToWebP(cut.file, crop, SCREENSHOT_WIDTH));
      const { image } = await send(URL, { method: 'POST', body: form }, looseObject({ image: str }));
      setContent((before) => ({ ...before, art: undefined, image: { ...before.image, [cut.language]: image }, alt: before.alt ?? { ...EMPTY_TEXT } }));
      setCut(null);
    } catch (err) {
      console.error('[admin-releases] Uploading a screenshot failed:', err);
      showFailure(err, t.errors.uploadFailed);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!note) return;
    setBusy('remove');
    try {
      const answer = await send(`${URL}?id=${encodeURIComponent(note.id)}`, { method: 'DELETE' }, looseObject({ note: nullable(noteWire) }));
      showToast(t.removed);
      onRemoved(note.id, answer.note);
    } catch (err) {
      console.error('[admin-releases] Removing a note failed:', err);
      showFailure(err, t.errors.saveFailed);
      setBusy(null);
    }
  };

  const changeDetails = (value: string) => {
    const details = write(content.details, value);
    change({ details: details.en.trim() || details.de.trim() ? details : undefined });
  };

  const shown = imageFor(content.image, language);
  /** What members would see with the frame as it stands */
  const preview: NoteContent = cut && cutPreview ? { ...content, art: undefined, image: { [language]: cutPreview }, alt: content.alt ?? EMPTY_TEXT } : content;
  const slide = slideFor({ id: '', area: content.area, version: content.version }, preview, language);
  const versionOptions = [{ value: '', label: t.noVersion }, ...versions.map((version) => ({ value: version, label: nameOfVersion(version, t, lang) }))];
  const artOptions = [
    { value: '', label: t.noPainting },
    ...ART_IDS.map((art) => ({ value: art, label: art })),
  ];

  const isChanged = cut !== null || JSON.stringify(content) !== JSON.stringify(saved);
  useUnsaved(isChanged);
  const leave = () => (isChanged ? setAsking('leave') : onBack());

  const isReady = missing.length === 0;
  const areaName = translate(lang, areaKey(content.area));
  /** A part of the note: always there on wide screens, behind its tab on phones */
  const part = (id: Step, children: ReactNode) => (isWide || step === id) && <section className="space-y-4">{children}</section>;
  const choice = <T extends string>(label: string, value: T, options: { value: T; label: string }[], onChange: (value: T) => void) =>
    isWide ? (
      <SelectField label={label} value={value} options={options} onChange={onChange} />
    ) : (
      <div>
        <p className="realm-field-label mb-1.5">{label}</p>
        <div role="radiogroup" aria-label={label} className="grid gap-2">
          {options.map((option) => (
            <OptionCard key={option.value} title={option.label} checked={option.value === value} onSelect={() => onChange(option.value)} />
          ))}
        </div>
      </div>
    );

  const texts = part(
    'text',
    <>
      <div>
        <p className="realm-field-label">{t.language}</p>
        <SegmentedControl
          className="realm-segmented--filter"
          label={t.language}
          value={language}
          onChange={setLanguage}
          options={LANGUAGES.map((locale) => ({ value: locale, label: t.languages[locale] }))}
        />
      </div>
      <TextField label={t.title} value={content.title[language]} maxLength={TITLE_MAX} showCounter onChange={(value) => change({ title: write(content.title, value) })} />
      <fieldset className="space-y-2">
        <legend className="realm-field-label">{t.points}</legend>
        {content.points.map((point, index) => (
          <div key={index} className="flex items-center gap-1">
            <TextField
              label={formatMessage(t.point, { n: index + 1 })}
              hideLabel
              className="min-w-0 flex-1"
              rows={2}
              value={point[language]}
              maxLength={POINT_MAX}
              onChange={(value) => change({ points: content.points.map((entry, i) => (i === index ? write(entry, value) : entry)) })}
            />
            {content.points.length > 1 && (
              <button
                type="button"
                className="realm-btn realm-btn--icon shrink-0"
                aria-label={formatMessage(t.removePoint, { n: index + 1 })}
                title={formatMessage(t.removePoint, { n: index + 1 })}
                onClick={() => change({ points: content.points.filter((_, i) => i !== index) })}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        ))}
        {content.points.length < POINTS_MAX && (
          <Button variant="ghost" size="sm" icon="plus" onClick={() => change({ points: [...content.points, { ...EMPTY_TEXT }] })}>
            {t.addPoint}
          </Button>
        )}
      </fieldset>
      <TextField label={t.details} hint={t.detailsHint} rows={6} value={content.details?.[language] ?? ''} maxLength={DETAILS_MAX} showCounter onChange={changeDetails} />
    </>,
  );

  const place = part(
    'place',
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <SelectField label={t.version} value={content.version ?? ''} options={versionOptions} onChange={(value) => change({ version: value || null })} />
        <SelectField label={t.area} value={content.area} options={areas} onChange={(area) => change({ area })} />
        {choice(
          t.audience,
          content.audience,
          RELEASE_AUDIENCES.map((value) => ({ value, label: t.audiences[value] })),
          (audience) => change({ audience }),
        )}
        {choice(
          t.display,
          content.highlight ? 'large' : 'row',
          [
            { value: 'large', label: t.displays.large },
            { value: 'row', label: t.displays.row },
          ],
          (value) => change({ highlight: value === 'large' }),
        )}
      </div>
      <div className="flex flex-col items-center gap-x-6 lg:flex-row lg:flex-wrap">
        {isWide && (
          <Button size="sm" variant="ghost" onClick={leave}>
            {t.back}
          </Button>
        )}
        {note?.proposal && (
          <Button size="sm" variant="ghost" onClick={() => note.proposal && setContent(note.proposal)}>
            {t.useProposal}
          </Button>
        )}
        {revision > 0 && (
          <Button size="sm" variant="danger" disabled={busy !== null} onClick={() => setAsking('remove')}>
            {t.remove}
          </Button>
        )}
      </div>
    </>,
  );

  const picture = part(
    'picture',
    <fieldset className="space-y-3">
      <legend className="realm-field-label">{cut ? t.crop : t.picture}</legend>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(event) => {
          const picked = event.target.files?.[0];
          if (picked) void startCut(picked);
          event.target.value = '';
        }}
      />
      {cut ? (
        <>
          <ImageCropEditor src={cut.url} alt="" uses={CUT_USES} value={cut.crops} onChange={(crops) => setCut({ ...cut, crops: crops.note ? crops : cut.crops })} labels={getTranslations(lang).imageUpload} bare hint={t.cropHint} />
          <div className="flex flex-wrap gap-x-6">
            <Button size="sm" variant="ghost" busy={busy === 'upload'} disabled={busy !== null} onClick={() => void upload()}>
              {busy === 'upload' ? t.uploading : t.uploadCrop}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setCut(null)}>
              {t.cancelCrop}
            </Button>
          </div>
        </>
      ) : (
        <>
          {!isWide && shown && <img src={shown} alt="" className="realm-painted-picture w-full" />}
          {!shown && !content.art && <p className="text-xs">{t.noPicture}</p>}
          <p className="text-xs text-fg-secondary">{t.pictureHint}</p>
          <div className="flex flex-wrap gap-x-6">
            <Button size="sm" variant="ghost" icon="image" disabled={busy !== null} onClick={() => file.current?.click()}>
              {shown ? t.replace : t.upload}
            </Button>
            {shown && (
              <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void cutAgain(shown)}>
                {t.changeCrop}
              </Button>
            )}
            {content.image && (
              <Button size="sm" variant="danger" onClick={() => change({ image: undefined, alt: undefined })}>
                {t.removePicture}
              </Button>
            )}
          </div>
        </>
      )}
      <SelectField
        label={t.painting}
        value={content.art ?? ''}
        options={artOptions}
        onChange={(value) => change(isArtId(value) ? { art: value, image: undefined, alt: undefined } : { art: undefined })}
      />
      {content.image && <TextField label={t.alt} value={content.alt?.[language] ?? ''} maxLength={ALT_MAX} onChange={(value) => change({ alt: write(content.alt, value) })} />}
    </fieldset>,
  );

  const largeView = part(
    'view',
    <div>
      <p className="realm-field-label mb-1.5">{t.previewLarge}</p>
      <div className="realm-surface p-4 sm:p-5">
        <h3 className="font-serif text-2xl font-medium text-heading">{slide.title}</h3>
        <p className="mb-4 text-xs text-fg-secondary">{placeLabel(content.area, content.version, (path, params) => translate(lang, path, params))}</p>
        <NoteView slide={slide} labels={getTranslations(lang).versions.view} />
      </div>
    </div>,
  );
  const cardView = part(
    'view',
    <div>
      <p className="realm-field-label mb-1.5">{t.previewCard}</p>
      <div className="max-w-sm">
        <NoteCard slides={[slide]} area={areaName} />
      </div>
    </div>,
  );

  return (
    <AdminPlace title={saved.title[lang] || (note ? t.untitled : t.create)} sub={note ? t.states[stateOf(note)] : t.states.draft} closeLabel={t.back} onClose={leave}>
      {!isWide && <Tabs className="mb-3" label={t.steps} value={step} onChange={setStep} tabs={STEPS.map((id) => ({ id, label: t.step[id] }))} />}
      <div className="grid items-start gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6 empty:hidden">
          {texts}
          {place}
        </div>
        <div className="min-w-0 space-y-6 empty:hidden">
          {largeView}
          {picture}
          {cardView}
        </div>
      </div>
      {!isReady && (
        <section className="mt-6 space-y-1" aria-labelledby="note-missing">
          <h3 id="note-missing" className="font-serif text-xl text-heading">
            {t.missing}
          </h3>
          <p className="text-sm">{new Intl.ListFormat(lang, { type: 'unit' }).format(missing)}</p>
          <p className="flex items-center gap-2 py-2 text-xs text-fg-secondary">
            <Icon name="lock" className="shrink-0" />
            {t.publishLocked}
          </p>
        </section>
      )}
      <div className="realm-admin__action">
        {isReady && (
          <Button variant="primary" busy={busy === 'publish'} disabled={busy !== null} onClick={() => void save('publish')}>
            {t.publish}
          </Button>
        )}
        <Button variant={isReady ? 'ghost' : 'primary'} busy={busy === 'draft'} disabled={busy !== null} onClick={() => void save('draft')}>
          {t.saveDraft}
        </Button>
      </div>

      <ConfirmDialog
        open={asking === 'leave'}
        title={admin.unsaved.title}
        keepLabel={admin.unsaved.keep}
        label={admin.unsaved.discard}
        closeLabel={admin.close}
        onConfirm={onBack}
        onClose={() => setAsking(null)}
      >
        {admin.unsaved.text}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'remove'}
        title={t.removeTitle}
        keepLabel={admin.cancel}
        label={t.remove}
        closeLabel={admin.close}
        busy={busy === 'remove'}
        onConfirm={() => void remove()}
        onClose={() => setAsking(null)}
      >
        {t.removeHint}
      </ConfirmDialog>
    </AdminPlace>
  );
}
