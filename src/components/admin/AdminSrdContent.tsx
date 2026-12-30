/**
 * Admin area: SRD content (plan 20261214_plan_content_images_and_srd_editing.md,
 * phase I2; redesign, stage 11). Platform admins search the SRD, give entries a picture and change
 * names, descriptions and rules values. Changes are stored as an overlay
 * (`srd_overrides` through /api/admin/srd) and can be reset per entry. Wide
 * screens keep the list beside the open entry, on phones it is a place of its own.
 */
import { apiFetch } from '../../lib/api/request';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ConfirmDialog from '../base/ConfirmDialog';
import EntityAvatar from '../base/EntityAvatar';
import { later } from '../base/Later';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import Icon, { type IconName } from '../base/Icon';
import { LoadingNote, PlaceholderRows } from '../base/Placeholder';
import SrdMechanicsFields, { srdWizardKind } from '../content/wizard/SrdMechanicsFields';
import { blankDraft, draftData, withData, type ContentDraft } from '../content/wizard/draft';
import { statBlockChoices } from '../content/wizard/statBlockRefs';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import '../../i18n/parts/base';
import { formatMessage } from '../../lib/ui/format';
import { showFailure, showToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { srdImageUrl } from '../../lib/assets';
import { compressImageToWebP } from '../../lib/images/compressor';
import { CONTENT_KINDS, localize, type ContentKind, type LocalizedText, type SrdLocalizedText } from '../../lib/srd/content';
import { validateContentData, problemFields } from '../../lib/srd/schema';
import { isObject } from '../../lib/validate';
import { ServerMessageError, serverMessageOf } from '../../lib/ui/serverMessage';
import { mergeEditedData, parseSrdImage, parseSrdOverride, SRD_IMAGE_CREDIT_MAX, SRD_IMAGE_USES, type SrdImage, type SrdOverride } from '../../lib/srd/overrides';
import type { SrdIndexEntry } from '../../lib/campaignContent/resolve';
import type { SrdName } from '../../lib/srd/load';
import '../../styles/admin.css';
import AdminPlace from './AdminPlace';
import { useUnsaved } from './useUnsaved';
import { useWide } from './useWide';

const ImageCropEditor = later(() => import('../base/ImageCropEditor'), { spinner: true });

type Dictionary = ReturnType<typeof getTranslations>;

/** Languages admins edit; English is the SRD's reference language */
const EDIT_LANGUAGES = ['en', 'de'] as const;
type EditLanguage = (typeof EDIT_LANGUAGES)[number];
const PAGE = 60;
const IMAGE_PRESET = { maxWidth: 1024, maxHeight: 1024, quality: 0.85 };

const KIND_ICONS: Record<ContentKind, IconName> = {
  class: 'shield',
  subclass: 'layers',
  species: 'footprints',
  background: 'scroll-text',
  feat: 'star',
  spell: 'wand',
  item: 'package',
  language: 'globe',
  monster: 'skull',
};

interface OverrideSummary {
  kind: ContentKind;
  slug: string;
  name: boolean;
  description: boolean;
  data: boolean;
  image: SrdImage | null;
}

interface IndexData {
  entries: SrdIndexEntry[];
  languages: SrdName[];
  overrides: Map<string, OverrideSummary>;
  /** Versions of the painted pictures entries show without an own one */
  painted: Map<string, string>;
}

const keyOf = (kind: string, slug: string) => `${kind}:${slug}`;

/** Address of an entry's painted picture; null when it has none. Only the console loads them one by one, members get packs ([SEC-1]) */
function paintedUrl({ painted }: IndexData, kind: ContentKind, slug: string): string | null {
  const version = painted.get(keyOf(kind, slug));
  return version ? `/api/admin/srd?kind=${kind}&slug=${encodeURIComponent(slug)}&painted=${version}` : null;
}

/** Narrows the list answer of /api/admin/srd */
function parseIndex(body: unknown): IndexData | null {
  if (!isObject(body)) return null;
  const { entries, languages, overrides, painted } = body;
  if (!Array.isArray(entries) || !Array.isArray(languages) || !Array.isArray(overrides) || !Array.isArray(painted)) return null;
  const map = new Map<string, OverrideSummary>();
  for (const item of overrides) {
    if (!isObject(item)) continue;
    const record = item;
    if (!(CONTENT_KINDS as readonly unknown[]).includes(record.kind) || typeof record.slug !== 'string') continue;
    const image = record.image === null ? null : parseSrdImage(record.image);
    map.set(keyOf(String(record.kind), record.slug), {
      kind: record.kind as ContentKind,
      slug: record.slug,
      name: record.name === true,
      description: record.description === true,
      data: record.data === true,
      image,
    });
  }
  const versions = new Map<string, string>();
  for (const item of painted) {
    if (isObject(item) && typeof item.kind === 'string' && typeof item.slug === 'string' && typeof item.version === 'string') versions.set(keyOf(item.kind, item.slug), item.version);
  }
  // Entries and languages come from the server's own loaders (already narrowed there)
  return { entries: entries as SrdIndexEntry[], languages: languages as SrdName[], overrides: map, painted: versions };
}

interface Chosen {
  kind: ContentKind;
  slug: string;
}

export default function AdminSrdContent({ lang }: { lang: Locale }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.adminSrd;
  const [index, setIndex] = useState<IndexData | null>(null);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<ContentKind>('monster');
  const [query, setQuery] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const isWide = useWide();
  const [selected, setSelected] = useState<Chosen | null>(null);
  /** The open entry has changes; what was asked for instead waits for an answer */
  const [isChanged, setIsChanged] = useState(false);
  const [wanted, setWanted] = useState<{ next: Chosen | null } | null>(null);
  const isSlow = useDelayedFlag(index === null && !failed);

  const load = useCallback(async () => {
    const response = await apiFetch('/api/admin/srd', { headers: { Accept: 'application/json' } }).catch(() => null);
    const parsed = response?.ok ? parseIndex(await response.json().catch(() => null)) : null;
    if (!parsed) {
      console.error('[admin-srd] Loading the SRD index failed:', response?.status ?? 'network');
      setFailed(true);
      return;
    }
    setIndex(parsed);
    setFailed(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const matches = useMemo(() => {
    if (!index) return [];
    const needle = query.trim().toLowerCase();
    return index.entries
      .filter((entry) => entry.kind === kind)
      .filter((entry) => !onlyChanged || index.overrides.has(keyOf(entry.kind, entry.slug)))
      .filter((entry) => !needle || entry.slug.includes(needle) || Object.values(entry.name).some((name) => name?.toLowerCase().includes(needle)))
      .sort((a, b) => localize(a.name, lang).localeCompare(localize(b.name, lang), lang));
  }, [index, kind, query, onlyChanged, lang]);

  if (failed && !index)
    return (
      <Alert
        tone="danger"
        action={
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            {dictionary.admin.retry}
          </Button>
        }
      >
        {t.loadFailed}
      </Alert>
    );
  if (!index) return isSlow ? <LoadingNote>{t.loading}</LoadingNote> : <PlaceholderRows count={6} className="h-16" />;

  const go = (next: Chosen | null) => {
    setSelected(next);
    setIsChanged(false);
    setWanted(null);
  };
  const choose = (next: Chosen | null) => (isChanged ? setWanted({ next }) : go(next));

  const editor = selected && (
    <SrdEntryEditor
      key={keyOf(selected.kind, selected.slug)}
      kind={selected.kind}
      slug={selected.slug}
      category={index.entries.find((item) => item.kind === selected.kind && item.slug === selected.slug)?.facts.category}
      lang={lang}
      dictionary={dictionary}
      index={index}
      onBack={() => choose(null)}
      onChanged={() => void load()}
      onDirty={setIsChanged}
    />
  );
  const question = (
    <ConfirmDialog
      open={wanted !== null}
      title={dictionary.admin.unsaved.title}
      keepLabel={dictionary.admin.unsaved.keep}
      label={dictionary.admin.unsaved.discard}
      closeLabel={dictionary.admin.close}
      onConfirm={() => wanted && go(wanted.next)}
      onClose={() => setWanted(null)}
    >
      {dictionary.admin.unsaved.text}
    </ConfirmDialog>
  );
  if (editor && !isWide)
    return (
      <>
        {editor}
        {question}
      </>
    );

  const list = (
    <div className="min-w-0 space-y-3">
      <div className="grid gap-3 lg:grid-cols-2 lg:items-end">
        <SelectField
          label={t.kind}
          value={kind}
          options={CONTENT_KINDS.map((value) => ({ value, label: t.kinds[value] }))}
          onChange={(value) => {
            setKind(value);
            setLimit(PAGE);
          }}
        />
        <SearchField
          label={t.search}
          hideLabel
          value={query}
          onChange={(value) => {
            setQuery(value);
            setLimit(PAGE);
          }}
          placeholder={t.search}
          clearLabel={dictionary.ui.clearSearch}
        />
      </div>
      <Checkbox checked={onlyChanged} onChange={setOnlyChanged} label={t.onlyChanged} />
      <p className="text-xs text-fg-secondary" aria-live="polite">
        {formatMessage(t.count, { shown: Math.min(limit, matches.length), total: matches.length })}
      </p>
      {matches.length === 0 ? (
        <p className="text-sm">{t.noResults}</p>
      ) : (
        <ul className="realm-surface realm-list-rule px-4">
          {matches.slice(0, limit).map((entry) => {
            const override = index.overrides.get(keyOf(entry.kind, entry.slug));
            const name = localize(entry.name, lang);
            const isOpen = selected?.kind === entry.kind && selected.slug === entry.slug;
            return (
              <li key={entry.slug}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-3 py-2 text-left"
                  aria-label={formatMessage(t.edit, { name })}
                  aria-current={isOpen || undefined}
                  onClick={() => choose({ kind: entry.kind, slug: entry.slug })}
                >
                  <span className="realm-painted-picture shrink-0">
                    <EntityAvatar src={override?.image ? srdImageUrl(override.image.path) : paintedUrl(index, entry.kind, entry.slug)} crop={override?.image?.crops?.avatar} size="md" fallback={KIND_ICONS[entry.kind]} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`font-serif text-lg leading-tight break-words ${isOpen ? 'realm-chosen inline-block pb-1.5' : 'block'}`}>{name}</span>
                    {override && <Tag variant="gold" className="block">{t.changed}</Tag>}
                  </span>
                  <Icon name="chevron-right" className="shrink-0 text-fg-secondary lg:hidden" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {matches.length > limit && (
        <div className="text-center lg:text-left">
          <Button size="sm" variant="ghost" onClick={() => setLimit((value) => value + PAGE)}>
            {t.more}
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="grid items-start gap-x-10 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      {!editor && <p className="text-sm lg:order-1 lg:pt-7">{t.intro}</p>}
      {list}
      {editor}
      {question}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

interface Original {
  name: SrdLocalizedText;
  description: SrdLocalizedText;
  data: Record<string, unknown>;
}

interface Loaded {
  original: Original;
  override: SrdOverride | null;
}

function parseEntry(body: unknown): Loaded | null {
  if (!isObject(body) || !isObject(body.original)) return null;
  const { override } = body;
  const { name, description, data } = body.original;
  const isText = (value: unknown): value is SrdLocalizedText => isObject(value) && typeof value.en === 'string';
  if (!isText(name) || !isText(description) || !isObject(data)) return null;
  const parsedOverride = override === null || override === undefined ? null : parseSrdOverride(override);
  return { original: { name, description, data }, override: parsedOverride };
}

/** Texts per edit language: the original with the override's languages */
const textsOf = (original: SrdLocalizedText, override: LocalizedText | null): Record<EditLanguage, string> =>
  Object.fromEntries(EDIT_LANGUAGES.map((language) => [language, override?.[language]?.trim() ? override[language] : (original[language] ?? '')])) as Record<EditLanguage, string>;

/** The languages that differ from the original; null when none does */
function changedTexts(texts: Record<EditLanguage, string>, original: SrdLocalizedText): LocalizedText | null {
  const changed = Object.fromEntries(EDIT_LANGUAGES.filter((language) => texts[language].trim() && texts[language] !== (original[language] ?? '')).map((language) => [language, texts[language]]));
  return Object.keys(changed).length > 0 ? (changed as LocalizedText) : null;
}

interface EditorProps {
  kind: ContentKind;
  slug: string;
  category: string | undefined;
  lang: Locale;
  dictionary: Dictionary;
  index: IndexData;
  onBack: () => void;
  onChanged: () => void;
  onDirty: (dirty: boolean) => void;
}

function SrdEntryEditor({ kind, slug, category, lang, dictionary, index, onBack, onChanged, onDirty }: EditorProps) {
  const t = dictionary.adminSrd;
  const wizardKind = srdWizardKind(kind);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [language, setLanguage] = useState<EditLanguage>(lang === 'de' ? 'de' : 'en');
  const [names, setNames] = useState<Record<EditLanguage, string>>({ en: '', de: '' });
  const [descriptions, setDescriptions] = useState<Record<EditLanguage, string>>({ en: '', de: '' });
  const [image, setImage] = useState<SrdImage | null>(null);
  const [cropping, setCropping] = useState(false);
  /** Full rules data (every language) the form works on */
  const [data, setData] = useState<Record<string, unknown>>({});
  const [draft, setDraft] = useState<ContentDraft | null>(null);
  const [draftDirty, setDraftDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [baseline, setBaseline] = useState('');
  const [asking, setAsking] = useState(false);
  const [resetting, setResetting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const isSlow = useDelayedFlag(loaded === null && !failed);
  const showSaving = useDelayedFlag(saving);
  const showUploading = useDelayedFlag(uploading);

  const namesFor = useCallback((language: string) => statBlockChoices(index.entries, index.languages, null, language).names, [index]);

  const apply = useCallback((next: Loaded) => {
    setLoaded(next);
    setNames(textsOf(next.original.name, next.override?.name ?? null));
    setDescriptions(textsOf(next.original.description, next.override?.description ?? null));
    setImage(next.override?.image ?? null);
    setData(next.override?.data ?? next.original.data);
    setDraft(null);
    setDraftDirty(false);
    setRevision(next.override?.revision ?? 0);
    setProblems([]);
  }, []);

  const loadEntry = useCallback(async () => {
    const response = await apiFetch(`/api/admin/srd?kind=${kind}&slug=${encodeURIComponent(slug)}`, { headers: { Accept: 'application/json' } }).catch(() => null);
    const parsed = response?.ok ? parseEntry(await response.json().catch(() => null)) : null;
    if (!parsed) {
      console.error('[admin-srd] Loading an entry failed:', response?.status ?? 'network');
      setFailed(true);
      return;
    }
    apply(parsed);
  }, [apply, kind, slug]);

  useEffect(() => {
    void loadEntry();
  }, [loadEntry]);

  /** The rules data with unsaved form edits merged in */
  const currentData = (): Record<string, unknown> => {
    const merged = draft && draftDirty && wizardKind ? mergeEditedData(data, draftData(wizardKind, draft, language)) : data;
    return isObject(merged) ? merged : data;
  };

  const openForm = (source: Record<string, unknown>, formLanguage: EditLanguage) => {
    if (!wizardKind) return;
    setDraft(withData(blankDraft(wizardKind, formLanguage), wizardKind, source, formLanguage, category, namesFor(formLanguage)));
    setDraftDirty(false);
  };

  const switchLanguage = (next: EditLanguage) => {
    const merged = currentData();
    setData(merged);
    if (draft) openForm(merged, next);
    setLanguage(next);
  };

  const snapshot = JSON.stringify({ names, descriptions, image, data: draftDirty ? 'dirty' : data });
  useEffect(() => {
    if (loaded && !baseline) setBaseline(snapshot);
  }, [loaded, baseline, snapshot]);
  const dirty = Boolean(baseline) && (snapshot !== baseline || draftDirty);

  useUnsaved(dirty);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const known = index.entries.find((entry) => entry.kind === kind && entry.slug === slug);
  const title = known ? localize(known.name, lang) : slug;
  const inPlace = (children: ReactNode) => (
    <AdminPlace title={title} sub={t.editKinds[kind]} closeLabel={t.back} onClose={onBack}>
      {children}
    </AdminPlace>
  );
  if (failed && !loaded) return inPlace(<Alert tone="danger">{t.errors.loadFailed}</Alert>);
  if (!loaded) return inPlace(isSlow ? <LoadingNote>{t.loading}</LoadingNote> : <PlaceholderRows count={6} />);
  const { original } = loaded;
  const displayName = names[language] || localize(original.name, lang);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const compressed = await compressImageToWebP(file, IMAGE_PRESET);
      URL.revokeObjectURL(compressed.previewUrl);
      const form = new FormData();
      form.append('kind', kind);
      form.append('slug', slug);
      form.append('file', compressed.file);
      const response = await apiFetch('/api/admin/srd', { method: 'POST', body: form });
      const body: unknown = await response.json().catch(() => null);
      const next = parseSrdImage({ path: isObject(body) ? body.path : undefined, width: compressed.width, height: compressed.height, ...(image?.credit ? { credit: image.credit } : {}) });
      if (!response.ok || !next) {
        console.error('[admin-srd] Uploading a picture failed:', response.status);
        showFailure(new ServerMessageError(serverMessageOf(body, ''), response.status), t.image.failed);
        return;
      }
      setImage(next);
      setCropping(true);
      showToast(t.image.uploaded);
    } catch (err) {
      console.error('[admin-srd] Preparing a picture failed:', err);
      showToast(t.image.failed, 'danger');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const save = async () => {
    const finalData = currentData();
    const dataChanged = JSON.stringify(finalData) !== JSON.stringify(original.data);
    if (dataChanged) {
      const found = validateContentData(kind, finalData);
      if (found.length > 0) {
        setProblems(found);
        return;
      }
    }
    setProblems([]);
    setSaving(true);
    try {
      const response = await apiFetch('/api/admin/srd', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          slug,
          revision,
          name: changedTexts(names, original.name),
          description: changedTexts(descriptions, original.description),
          data: dataChanged ? finalData : null,
          image,
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        console.error('[admin-srd] Saving failed:', response.status);
        showFailure(new ServerMessageError(serverMessageOf(body, ''), response.status), t.errors.saveFailed);
        return;
      }
      const override = isObject(body) && body.override ? parseSrdOverride(body.override) : null;
      apply({ original, override });
      setBaseline('');
      showToast(t.saved);
      onChanged();
    } catch (err) {
      console.error('[admin-srd] Saving failed:', err);
      showToast(t.errors.saveFailed, 'danger');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setResetting(true);
    const response = await apiFetch(`/api/admin/srd?kind=${kind}&slug=${encodeURIComponent(slug)}`, { method: 'DELETE' }).catch(() => null);
    setResetting(false);
    if (!response?.ok) {
      console.error('[admin-srd] Resetting failed:', response?.status ?? 'network');
      showToast(t.errors.saveFailed, 'danger');
      return;
    }
    setAsking(false);
    apply({ original, override: null });
    setBaseline('');
    showToast(t.resetDone);
    onChanged();
  };

  const imageUrl = image ? srdImageUrl(image.path) : null;
  const painted = paintedUrl(index, kind, slug);
  const alt = formatMessage(t.image.alt, { name: displayName });
  /** The SRD's own text under a field that differs from it, with the way back */
  const originalOf = (text: string | undefined, isDifferent: boolean, use: () => void) =>
    isDifferent && (
      <div className="flex items-start justify-between gap-4 text-xs">
        <p className="line-clamp-3 min-w-0 py-1.5 break-words text-fg-secondary">{formatMessage(t.texts.original, { text: text ?? '' })}</p>
        <Button size="sm" variant="ghost" className="shrink-0" onClick={use}>
          {t.texts.useOriginal}
        </Button>
      </div>
    );
  const [originalName, originalDescription] = [original.name[language] ?? '', original.description[language] ?? ''];
  const uploadButton = (
    <Button size="sm" variant="ghost" icon="image" busy={showUploading} disabled={uploading} onClick={() => fileInput.current?.click()}>
      {showUploading ? t.image.uploading : imageUrl ? t.image.replace : t.image.choose}
    </Button>
  );
  return inPlace(
    <div className="space-y-6">
      <section className="space-y-3" aria-label={t.image.title}>
        <input ref={fileInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => event.target.files?.[0] && void upload(event.target.files[0])} />
        <div className="flex items-start gap-4">
          <span className="realm-painted-picture shrink-0">
            <EntityAvatar src={imageUrl ?? painted} crop={image?.crops?.avatar} size="lg" fallback={KIND_ICONS[kind]} />
          </span>
          <div className="min-w-0 text-xs">
            <h2 className="hidden font-serif text-2xl leading-tight break-words text-heading lg:block">{title}</h2>
            <p>{imageUrl ? painted && t.image.paintedBelow : painted ? t.image.painted : t.image.none}</p>
            <div className="flex flex-wrap gap-x-5">
              {uploadButton}
              {imageUrl && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => setCropping((value) => !value)}>
                    {cropping ? dictionary.imageUpload.doneCrop : dictionary.imageUpload.adjustCrop}
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => setImage(null)}>
                    {t.image.remove}
                  </Button>
                </>
              )}
            </div>
            <p className="hidden lg:block">{t.image.hint}</p>
          </div>
        </div>
        <p className="text-xs lg:hidden">{t.image.hint}</p>
        {imageUrl && image && (
          <>
            {cropping && <ImageCropEditor src={imageUrl} alt={alt} uses={SRD_IMAGE_USES} value={image.crops ?? {}} onChange={(crops) => setImage({ ...image, crops })} labels={dictionary.imageUpload} />}
            {!cropping && <img src={imageUrl} alt={alt} className="realm-painted-picture max-h-72" />}
            <TextField label={t.image.credit} value={image.credit ?? ''} onChange={(credit) => setImage({ ...image, credit: credit || undefined })} hint={t.image.creditHint} maxLength={SRD_IMAGE_CREDIT_MAX} />
          </>
        )}
      </section>

      <section className="space-y-3" aria-label={t.texts.title}>
        <h3 className="font-serif text-2xl text-heading lg:hidden">{t.texts.title}</h3>
        <SegmentedControl className="realm-segmented--filter" label={t.language} value={language} onChange={switchLanguage} options={EDIT_LANGUAGES.map((value) => ({ value, label: t.languages[value] }))} />
        <div>
          <TextField label={t.texts.name} value={names[language]} onChange={(value) => setNames({ ...names, [language]: value })} maxLength={200} />
          {originalOf(originalName, names[language] !== originalName, () => setNames({ ...names, [language]: originalName }))}
        </div>
        <div>
          <TextField label={t.texts.description} value={descriptions[language]} onChange={(value) => setDescriptions({ ...descriptions, [language]: value })} rows={8} maxLength={40000} />
          {originalOf(originalDescription, descriptions[language] !== originalDescription, () => setDescriptions({ ...descriptions, [language]: originalDescription }))}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="srd-mechanics-title">
        <h3 id="srd-mechanics-title" className="font-serif text-2xl text-heading">
          {t.mechanics.title}
        </h3>
        {!wizardKind ? (
          <p className="text-sm">{t.mechanics.noForm}</p>
        ) : draft ? (
          <>
            <p className="text-xs">{t.mechanics.hint}</p>
            <SrdMechanicsFields
              kind={wizardKind}
              draft={draft}
              onChange={(next) => {
                setDraft(next);
                setDraftDirty(true);
              }}
              lang={language}
              dictionary={dictionary}
              srd={index.entries}
              srdLanguages={index.languages}
            />
          </>
        ) : (
          <button type="button" className="realm-surface realm-surface--link flex w-full cursor-pointer items-center gap-4 px-4 py-3 text-left" onClick={() => openForm(data, language)}>
            <Icon name="pencil" className="shrink-0 text-lg text-fg-secondary" />
            <span className="min-w-0 flex-1 text-xs">
              <strong className="block text-sm">{t.mechanics.edit}</strong>
              {t.mechanics.hint}
            </span>
            <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
          </button>
        )}
        {wizardKind && (draftDirty || JSON.stringify(data) !== JSON.stringify(original.data)) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setData(original.data);
              if (draft) openForm(original.data, language);
            }}
          >
            {t.mechanics.reset}
          </Button>
        )}
        {problems.length > 0 && <Alert tone="danger">{formatMessage(t.mechanics.invalid, { problems: problemFields(problems) })}</Alert>}
      </section>

      {loaded.override && (
        <div className="text-center lg:text-left">
          <Button variant="danger" onClick={() => setAsking(true)}>
            {t.reset}
          </Button>
        </div>
      )}
      <div className="realm-admin__action">
        <Button variant="primary" busy={showSaving} disabled={saving || !dirty} onClick={() => void save()}>
          {showSaving ? t.saving : t.save}
        </Button>
        {dirty && <span className="text-xs lg:hidden">{t.unsaved}</span>}
        <Button variant="ghost" className="max-lg:hidden" onClick={onBack}>
          {t.back}
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        title={t.resetTitle}
        keepLabel={dictionary.admin.cancel}
        label={t.resetBtn}
        closeLabel={dictionary.admin.close}
        busy={resetting}
        onConfirm={() => void reset()}
        onClose={() => setAsking(false)}
      >
        {t.resetConfirm}
      </ConfirmDialog>
    </div>,
  );
}
