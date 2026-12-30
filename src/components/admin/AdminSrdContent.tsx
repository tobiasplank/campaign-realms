/**
 * Admin area: SRD content (plan 20261214_plan_content_images_and_srd_editing.md,
 * phase I2; redesign, stage 11). Platform admins search the SRD, give entries a picture and change
 * names, descriptions and rules values. Changes are stored as an overlay
 * (`srd_overrides` through /api/admin/srd) and can be reset per entry. Wide
 * screens keep the list beside the open entry, on phones it is a place of its own.
 */
import { apiFetch } from '../../lib/api/request';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import ConfirmDialog from '../base/ConfirmDialog';
import EntityAvatar from '../base/EntityAvatar';
import { later } from '../base/Later';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import Icon from '../base/Icon';
import { LoadingNote, PlaceholderRows } from '../base/Placeholder';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import '../../i18n/parts/imageUpload';
import '../../i18n/parts/base';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { srdImageUrl } from '../../lib/assets';
import { CONTENT_KINDS, localize, type ContentKind } from '../../lib/srd/content';
import { keyOf, KIND_ICONS, paintedUrl, parseIndex, type IndexData } from '../../lib/admin/srdIndex';
import '../../styles/admin.css';
import { useWide } from './useWide';

/** The rules forms are large; they come with the first entry somebody opens */
const SrdEntryEditor = later(() => import('./SrdEntryEditor'), { placeholder: () => <PlaceholderRows count={6} /> });

const PAGE = 60;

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
      {!editor && <p className="realm-on-picture text-sm">{t.intro}</p>}
      <div className="grid gap-3">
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
      {list}
      {editor}
      {question}
    </div>
  );
}

