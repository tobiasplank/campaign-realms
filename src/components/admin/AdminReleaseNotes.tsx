/**
 * Admin console: release notes (plan 20261221_plan_next_stage/01_versioning.md,
 * phase 3). Admins check the proposals a build brings, change or write notes
 * in both languages and publish them; members see nothing before that. A
 * screenshot is cut to its visible part before the upload, and both previews
 * show it while the frame moves (plan 04, section 11: FB-14).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import { later } from '../base/Later';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import NoteCard from '../releases/NoteCard';
import NoteView from '../releases/NoteView';
import { getTranslations, translate, type Locale } from '../../i18n';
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
  newNoteId,
  parseNoteContent,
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
import { formatMessage } from '../../lib/ui/format';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { showFailure, showToast } from '../../lib/ui/toast';
import { versionLabel } from '../../lib/versions/display';
import '../../styles/releases.css';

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
const listWire = looseObject({ notes: arr(noteWire), versions: arr(str) });

const toError = (status: number, message: string | undefined) => (message ? new ServerMessageError(message, status) : new Error('release notes'));
const send = <T,>(url: string, init: RequestInit | undefined, wire: Parser<T>) => fetchWire(url, init, wire, toError, { requireSuccess: true });

const EMPTY_TEXT: LocalizedText = { en: '', de: '' };
const emptyNote = (): NoteContent => ({ version: null, audience: 'all', highlight: false, area: 'app', title: { ...EMPTY_TEXT }, points: [{ ...EMPTY_TEXT }] });

/** What the editor opens: the unpublished text first */
const contentOf = (note: AdminNote): NoteContent => note.draft ?? note.published ?? note.proposal ?? emptyNote();

function stateOf(note: AdminNote): keyof Labels['states'] | null {
  if (note.draft) return note.published ? 'changed' : 'draft';
  return note.published ? null : 'proposal';
}

export default function AdminReleaseNotes({ lang }: { lang: Locale }) {
  const t = getTranslations(lang).versions.notes;
  const [data, setData] = useState<{ notes: AdminNote[]; versions: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  /** Id of the open note, or `new` */
  const [open, setOpen] = useState<string | null>(null);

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

  if (failed && !data) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!data) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  const store = (id: string, note: AdminNote | null) =>
    setData({ ...data, notes: [...data.notes.filter((entry) => entry.id !== id), ...(note ? [note] : [])].sort((a, b) => (a.id < b.id ? 1 : -1)) });
  const current = data.notes.find((note) => note.id === open) ?? null;
  const name = (note: AdminNote) => contentOf(note).title[lang] || t.untitled;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-fg-secondary">{t.intro}</p>
        <Button icon="plus" onClick={() => setOpen('new')}>
          {t.create}
        </Button>
      </div>
      <div className="realm-note-editor" data-open={open !== null || undefined}>
        <nav aria-label={t.list} className="rounded-xl border border-line-subtle bg-surface p-2">
          <ul>
            {data.notes.map((note) => {
              const state = stateOf(note);
              return (
                <li key={note.id}>
                  <button
                    type="button"
                    className={`w-full rounded-lg border px-3 py-2 text-left hover:bg-surface-hover ${note.id === open ? 'border-line-accent bg-surface-hover' : 'border-transparent'}`}
                    aria-current={note.id === open || undefined}
                    onClick={() => setOpen(note.id)}
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2 text-2xs">
                      <span className="text-accent">{translate(lang, areaKey(contentOf(note).area))}</span>
                      {state && <Tag variant={state === 'proposal' ? 'warning' : 'gold'}>{t.states[state]}</Tag>}
                    </span>
                    <span className="block text-sm text-fg">{name(note)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        {open !== null && (
          <NoteEditor
            key={open}
            t={t}
            lang={lang}
            note={current}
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
        )}
      </div>
    </div>
  );
}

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

function NoteEditor({ t, lang, note, versions, taken, onBack, onStored, onRemoved }: EditorProps) {
  const [content, setContent] = useState<NoteContent>(() => (note ? contentOf(note) : emptyNote()));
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
  const missing = LANGUAGES.flatMap((locale) => {
    const at = { language: t.languages[locale] };
    return [
      ...(content.title[locale].trim() ? [] : [formatMessage(t.fields.title, at)]),
      ...(content.points.length > 0 && content.points.every((point) => point[locale].trim()) ? [] : [formatMessage(t.fields.points, at)]),
      // An explanation is optional, but then it stands in both languages
      ...(content.details && !content.details[locale].trim() ? [formatMessage(t.fields.details, at)] : []),
      ...(content.image && !content.alt?.[locale].trim() ? [formatMessage(t.fields.alt, at)] : []),
    ];
  });
  if (!content.image && !content.art) missing.push(t.fields.picture);
  if (cut) missing.push(t.fields.crop);

  const ownId = (): string => (id.current ??= newNoteId(content.title.en || content.title.de, new Date().toISOString().slice(0, 10), taken) ?? newNoteId('note', new Date().toISOString().slice(0, 10), taken) ?? '');

  const save = async (action: 'draft' | 'publish') => {
    setBusy(action);
    try {
      const answer = await send(URL, { method: 'PUT', body: JSON.stringify({ id: ownId(), revision, action, content }) }, looseObject({ note: noteWire }));
      setRevision(answer.note.revision);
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
  const versionOptions = [{ value: '', label: t.noVersion }, ...versions.map((version) => ({ value: version, label: versionLabel(version, (path, params) => translate(lang, path, params)) }))];
  const artOptions = [
    { value: '', label: t.noPainting },
    ...ART_IDS.map((art) => ({ value: art, label: art })),
  ];

  return (
    <div className="realm-note-form rounded-xl border border-line-subtle bg-surface p-4 sm:p-6">
      <div className="min-w-0 space-y-4">
        <div className="realm-note-back">
          <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack}>
            {t.back}
          </Button>
        </div>
        <SegmentedControl label={t.language} value={language} onChange={setLanguage} options={LANGUAGES.map((locale) => ({ value: locale, label: t.languages[locale] }))} />
        <TextField label={t.title} value={content.title[language]} maxLength={TITLE_MAX} showCounter onChange={(value) => change({ title: write(content.title, value) })} />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-fg">{t.points}</legend>
          {content.points.map((point, index) => (
            <div key={index} className="flex items-center gap-2">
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
                <Button variant="ghost" size="sm" icon="close" aria-label={formatMessage(t.removePoint, { n: index + 1 })} onClick={() => change({ points: content.points.filter((_, i) => i !== index) })} />
              )}
            </div>
          ))}
          {content.points.length < POINTS_MAX && (
            <Button variant="ghost" size="sm" icon="plus" onClick={() => change({ points: [...content.points, { ...EMPTY_TEXT }] })}>
              {t.addPoint}
            </Button>
          )}
        </fieldset>
        <TextField label={t.details} hint={t.detailsHint} rows={7} value={content.details?.[language] ?? ''} maxLength={DETAILS_MAX} showCounter onChange={changeDetails} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField label={t.version} value={content.version ?? ''} options={versionOptions} onChange={(value) => change({ version: value || null })} />
          <SelectField label={t.area} value={content.area} options={areas} onChange={(area) => change({ area })} />
          <SelectField label={t.audience} value={content.audience} options={RELEASE_AUDIENCES.map((value) => ({ value, label: t.audiences[value] }))} onChange={(audience) => change({ audience })} />
          <SelectField
            label={t.display}
            value={content.highlight ? 'large' : 'row'}
            options={[
              { value: 'large', label: t.displays.large },
              { value: 'row', label: t.displays.row },
            ]}
            onChange={(value) => change({ highlight: value === 'large' })}
          />
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-fg">{t.picture}</legend>
          <p className="text-2xs text-fg-muted">{t.pictureHint}</p>
          {!shown && !content.art && <p className="text-sm text-fg-muted">{t.noPicture}</p>}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => {
            const picked = event.target.files?.[0];
            if (picked) void startCut(picked);
            event.target.value = '';
          }} />
          <div className="flex flex-wrap items-end gap-3">
            <Button icon="upload" disabled={busy !== null} onClick={() => file.current?.click()}>
              {t.upload}
            </Button>
            {shown && !cut && (
              <Button icon="crop" disabled={busy !== null} onClick={() => void cutAgain(shown)}>
                {t.changeCrop}
              </Button>
            )}
            {content.image && !cut && (
              <Button variant="ghost" icon="trash" onClick={() => change({ image: undefined, alt: undefined })}>
                {t.removePicture}
              </Button>
            )}
          </div>
          {cut && (
            <div className="space-y-3 rounded-lg border border-line-subtle p-4">
              <h4 className="text-sm font-semibold text-fg">{t.crop}</h4>
              <ImageCropEditor src={cut.url} alt="" uses={CUT_USES} value={cut.crops} onChange={(crops) => setCut({ ...cut, crops: crops.note ? crops : cut.crops })} labels={getTranslations(lang).imageUpload} bare hint={t.cropHint} />
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" disabled={busy !== null} onClick={() => setCut(null)}>
                  {t.cancelCrop}
                </Button>
                <Button variant="primary" icon="upload" busy={busy === 'upload'} disabled={busy !== null} onClick={() => void upload()}>
                  {busy === 'upload' ? t.uploading : t.uploadCrop}
                </Button>
              </div>
            </div>
          )}
          <SelectField
            label={t.painting}
            value={content.art ?? ''}
            options={artOptions}
            onChange={(value) => change(isArtId(value) ? { art: value, image: undefined, alt: undefined } : { art: undefined })}
          />
          {content.image && <TextField label={t.alt} value={content.alt?.[language] ?? ''} maxLength={ALT_MAX} onChange={(value) => change({ alt: write(content.alt, value) })} />}
        </fieldset>
        <div className="space-y-3 border-t border-line-subtle pt-4">
          {revision > 0 && <p className="text-2xs text-fg-muted">{t.removeHint}</p>}
          {missing.length > 0 && <p className="text-xs text-warning">{formatMessage(t.missing, { fields: new Intl.ListFormat(lang).format(missing) })}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon="send" busy={busy === 'publish'} disabled={busy !== null || missing.length > 0} onClick={() => void save('publish')}>
              {t.publish}
            </Button>
            <Button icon="save" busy={busy === 'draft'} disabled={busy !== null} onClick={() => void save('draft')}>
              {t.saveDraft}
            </Button>
            {note?.proposal && (
              <Button variant="ghost" onClick={() => note.proposal && setContent(note.proposal)}>
                {t.useProposal}
              </Button>
            )}
            {revision > 0 && (
              <ConfirmButton icon="trash" tone="danger-hover" size="md" confirmLabel={t.removeConfirm} busy={busy === 'remove'} disabled={busy !== null} onConfirm={remove}>
                {t.remove}
              </ConfirmButton>
            )}
          </div>
        </div>
      </div>
      <div className="min-w-0 space-y-2">
        <p className="text-xs text-fg-muted">{t.previewLarge}</p>
        <div className="rounded-xl border border-line bg-surface p-4 sm:p-5">
          <h3 className="font-serif text-2xl font-medium text-heading">{slide.title}</h3>
          <p className="mb-4 text-xs text-fg-muted">{placeLabel(content.area, content.version, (path, params) => translate(lang, path, params))}</p>
          <NoteView slide={slide} labels={getTranslations(lang).versions.view} />
        </div>
        <p className="pt-2 text-xs text-fg-muted">{t.previewCard}</p>
        <div className="max-w-xs">
          <NoteCard slides={[slide]} area={translate(lang, areaKey(content.area))} />
        </div>
      </div>
    </div>
  );
}
