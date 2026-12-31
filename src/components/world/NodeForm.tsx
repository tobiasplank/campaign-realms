/**
 * The form of an entry of the world: a new one or one that is edited, for DM
 * roles. It loads when someone opens it (WorldApp.tsx).
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import WorldPicker from './WorldPicker';
import { PersonLinkFields, type PersonLinkData } from './PersonLinks';
import type { Locale } from '../../i18n';
import '../../styles/campaign.css';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { descendantIds, type WikiSource, type WorldGraph, type WorldNode } from '../../lib/world';
import { WORLD_LIMITS, WORLD_PERSON_TYPES, WORLD_TYPES, type WorldType } from '../../lib/world/node';
import { NO_PERSON_LINKS, personLinksToSave, type PersonLinkValue } from '../../lib/world/secret';

export type Editing = { mode: 'new'; parentId: string | null } | { mode: 'edit'; node: WorldNode };

const isPersonType = (type: WorldType): boolean => (WORLD_PERSON_TYPES as readonly string[]).includes(type);

type NodeFormInput = { title: string; type: WorldType; parentId: string | null; summary: string; wikiId: string | null; visibility: 'party' | 'gm' };

export default function NodeForm(props: {
  editing: Editing;
  graph: WorldGraph;
  wiki: WikiSource[] | null;
  links: PersonLinkData | null;
  dictionary: TranslationDictionary;
  lang: Locale;
  onCancel: () => void;
  /** `personLinks`: what `personLinksToSave` says; null leaves the stored links alone */
  onSave: (input: NodeFormInput, previous: WorldNode | null, personLinks: PersonLinkValue | null) => Promise<void>;
}) {
  const { dictionary, graph } = props;
  const t = dictionary.world.page;
  const labels = dictionary.world;
  const previous = props.editing.mode === 'edit' ? props.editing.node : null;
  const [title, setTitle] = useState(previous?.payload.title ?? '');
  const [type, setType] = useState<WorldType>(previous?.payload.type ?? 'city');
  const [parentId, setParentId] = useState<string | null>(previous ? previous.payload.parentId : props.editing.mode === 'new' ? props.editing.parentId : null);
  const [summary, setSummary] = useState(previous?.payload.summary ?? '');
  const [wikiId, setWikiId] = useState<string>(previous?.payload.wikiId ?? '');
  const [visibility, setVisibility] = useState<'party' | 'gm'>(previous && previous.visibility !== 'party' ? 'gm' : 'party');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The links may load after the form opened: until someone picks, the form follows what is stored
  const storedLinks = props.links ? ((previous && props.links.secrets.get(previous.id)?.payload) ?? null) : undefined;
  const [editedLinks, setEditedLinks] = useState<PersonLinkValue | null>(null);

  const wikiOptions = useMemo(() => {
    const collator = new Intl.Collator(props.lang, { sensitivity: 'base', numeric: true });
    const options = (props.wiki ?? [])
      .filter((item) => item.id === wikiId || !graph.byWikiId.has(item.id) || graph.byWikiId.get(item.id)?.id === previous?.id)
      .sort((a, b) => collator.compare(a.payload.title, b.payload.title))
      .map((item) => ({ value: item.id, label: item.payload.title }));
    // A linked article the reader can't open (or without the codex) keeps its value
    if (wikiId && !options.some((option) => option.value === wikiId)) options.unshift({ value: wikiId, label: t.wikiHidden });
    return [{ value: '', label: t.wikiNone }, ...options];
  }, [props.wiki, props.lang, graph, wikiId, previous?.id, t.wikiHidden, t.wikiNone]);

  const submit = async () => {
    if (!title.trim()) return setError(labels.titleRequired);
    if (previous && parentId && (parentId === previous.id || descendantIds(graph, previous.id).has(parentId))) return setError(t.parentLoop);
    setBusy(true);
    setError(null);
    try {
      await props.onSave({ title, type, parentId, summary, wikiId: wikiId || null, visibility }, previous, personLinksToSave(storedLinks, editedLinks, isPersonType(type)));
    } catch (err) {
      console.error('[world] Saving a node failed:', err);
      setError(err instanceof ContentRequestError && err.status === 403 ? labels.forbidden : t.saveFailed);
      setBusy(false);
    }
  };

  return (
    <form
      className="max-w-3xl space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h1 className="realm-module-header__title realm-on-picture mb-8">{previous ? t.editTitle : t.newEntry}</h1>
      {error && <Alert tone="danger">{error}</Alert>}
      <TextField label={labels.title} value={title} onChange={setTitle} maxLength={WORLD_LIMITS.title} required />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label={labels.type} value={type} options={WORLD_TYPES.map((value) => ({ value, label: dictionary.codex.types[value] }))} onChange={setType} />
        <SelectField
          label={labels.visibility}
          value={visibility}
          options={[
            { value: 'party', label: labels.visibilityParty },
            { value: 'gm', label: labels.visibilityGm },
          ]}
          onChange={setVisibility}
        />
      </div>
      <WorldPicker label={labels.parent} graph={graph} value={parentId} onChange={setParentId} kind="any" labels={{ ...labels, none: t.topLevel }} types={dictionary.codex.types} />
      <TextField label={t.summary} value={summary} onChange={setSummary} rows={4} maxLength={WORLD_LIMITS.summary} showCounter />
      {(props.wiki || wikiId) && <SelectField label={t.wiki} value={wikiId} options={wikiOptions} onChange={setWikiId} hint={t.wikiHint} />}
      {props.links && isPersonType(type) && <PersonLinkFields labels={dictionary.world.combat} data={props.links} value={editedLinks ?? storedLinks ?? NO_PERSON_LINKS} onChange={setEditedLinks} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={busy}>
          {t.save}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={busy}>
          {labels.cancel}
        </Button>
      </div>
    </form>
  );
}
