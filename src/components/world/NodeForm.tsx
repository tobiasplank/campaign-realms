/**
 * The form of an entry of the world: a new one or one that is edited, for DM
 * roles, and the memberships of a character. It loads when someone opens it
 * (WorldApp.tsx).
 */
import { useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import FormTop from '../base/FormTop';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import WorldPicker from './WorldPicker';
import { PersonLinkFields } from './PersonLinks';
import type { PersonLinkData } from './usePersonLinks';
import { MembershipsField, PlacesField, RanksField } from './TiesFields';
import type { Locale } from '../../i18n';
import '../../styles/campaign.css';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import '../../i18n/parts/worldEdit';
import type { TranslationDictionary } from '../../i18n/en';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { descendantIds, matchesKind, type WorldGraph, type WorldNode } from '../../lib/world';
import type { WikiSource } from '../../lib/world/wikiImport';
import { WORLD_LIMITS, WORLD_TYPES, type WorldType } from '../../lib/world/node';
import { NO_PERSON_LINKS, personLinksToSave, type PersonLinkValue } from '../../lib/world/secret';
import { hiddenRanks, NO_TIES, openlyBorne, type Membership, type WorldTies } from '../../lib/world/ties';
import { knownRanks, wayTo, type WorldView } from '../../lib/world/views';

/** What a new entry starts with; `placeId`: what it lies in, or where it is */
export interface NewEntry {
  mode: 'new';
  type?: WorldType;
  title?: string;
  placeId?: string;
  member?: Membership;
}

export type Editing = NewEntry | { mode: 'edit'; node: WorldNode };

type NodeFormInput = { title: string; type: WorldType; parentId: string | null; summary: string; wikiId: string | null; visibility: 'party' | 'gm'; ties: WorldTies; /** Ranks a DM marked as known to DM roles only, or opened */ rankMarks?: ReadonlyMap<string, boolean> };

interface NodeFormProps {
  editing: Editing;
  graph: WorldGraph;
  /** Who belongs to which organization, characters included */
  groups: WorldView;
  wiki: WikiSource[] | null;
  links: PersonLinkData | null;
  dictionary: TranslationDictionary;
  lang: Locale;
  onCancel: () => void;
  /** `personLinks`: what `personLinksToSave` says; null leaves the stored links alone */
  onSave: (input: NodeFormInput, previous: WorldNode | null, personLinks: PersonLinkValue | null) => Promise<void>;
  onSaveCharacter: (character: WorldNode, member: Membership[]) => Promise<void>;
}

export default function NodeForm(props: NodeFormProps) {
  const { editing } = props;
  return editing.mode === 'edit' && editing.node.character ? <CharacterForm {...props} character={editing.node} /> : <EntryForm {...props} />;
}

function useSaving(failed: string, forbidden: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (save: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await save();
    } catch (err) {
      console.error('[world] Saving an entry failed:', err);
      setError(err instanceof ContentRequestError && err.status === 403 ? forbidden : failed);
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

function FormFrame({ title, about, busy, error, dictionary, onSubmit, onCancel, children }: { title: string; about?: string; busy: boolean; error: string | null; dictionary: TranslationDictionary; onSubmit: () => void; onCancel: () => void; children: ReactNode }) {
  return (
    <form
      className="max-w-3xl space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <FormTop cancel={dictionary.world.cancel} onCancel={onCancel} save={dictionary.world.page.save} busy={busy} />
      <header className="realm-on-picture mb-8">
        <h1 className="realm-module-header__title">{title}</h1>
        {about && <p>{about}</p>}
      </header>
      {error && <Alert tone="danger">{error}</Alert>}
      {children}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" icon="save" busy={busy}>
          {dictionary.world.page.save}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          {dictionary.world.cancel}
        </Button>
      </div>
    </form>
  );
}

const ranksOf = (graph: WorldGraph, groups: WorldView) => (groupId: string) => {
  const group = graph.byId.get(groupId);
  return group ? knownRanks(group, [...groups.byId.values()]) : [];
};

function CharacterForm({ character, graph, groups, dictionary, onCancel, onSaveCharacter }: NodeFormProps & { character: WorldNode }) {
  const t = dictionary.world.page;
  const [member, setMember] = useState<Membership[]>(character.ties?.member ?? []);
  const { busy, error, run } = useSaving(dictionary.worldEdit.tiesFailed, dictionary.world.forbidden);
  return (
    <FormFrame title={character.payload.title} about={t.character} busy={busy} error={error} dictionary={dictionary} onCancel={onCancel} onSubmit={() => void run(() => onSaveCharacter(character, member))}>
      <MembershipsField graph={graph} dictionary={dictionary} member={member} hidden={false} ranksOf={ranksOf(graph, groups)} onChange={setMember} />
      <p className="text-2xs text-fg-secondary">{dictionary.worldEdit.characterPlaceHint}</p>
    </FormFrame>
  );
}

function EntryForm(props: NodeFormProps) {
  const { dictionary, graph, groups, editing } = props;
  const t = dictionary.world.page;
  const labels = dictionary.world;
  const previous = editing.mode === 'edit' ? editing.node : null;
  const fresh: NewEntry = editing.mode === 'new' ? editing : { mode: 'new' };
  const [title, setTitle] = useState(previous?.payload.title ?? fresh.title ?? '');
  const [type, setType] = useState<WorldType>(previous?.payload.type ?? fresh.type ?? 'city');
  const [parentId, setParentId] = useState<string | null>(previous?.payload.parentId ?? fresh.placeId ?? null);
  const [ties, setTies] = useState<WorldTies>(() => {
    if (previous?.ties) return { ...previous.ties, ranks: knownRanks(previous, [...groups.byId.values()]) };
    return { ...NO_TIES, places: fresh.placeId ? [fresh.placeId] : [], seat: fresh.placeId ?? null, member: fresh.member ? [fresh.member] : [] };
  });
  const [rankMarks, setRankMarks] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [summary, setSummary] = useState(previous?.payload.summary ?? '');
  const [wikiId, setWikiId] = useState<string>(previous?.payload.wikiId ?? '');
  const [visibility, setVisibility] = useState<'party' | 'gm'>(previous && previous.visibility !== 'party' ? 'gm' : 'party');
  const { busy, error, setError, run } = useSaving(t.saveFailed, labels.forbidden);
  // The links may load after the form opened: until someone picks, the form follows what is stored
  const storedLinks = props.links ? ((previous && props.links.secrets.get(previous.id)?.payload) ?? null) : undefined;
  const [editedLinks, setEditedLinks] = useState<PersonLinkValue | null>(null);
  const isPerson = matchesKind(type, 'person');
  const isGroup = matchesKind(type, 'group');

  const wikiOptions = useMemo(() => {
    const collator = new Intl.Collator(props.lang, { sensitivity: 'base', numeric: true });
    const options = (props.wiki ?? [])
      .filter((item) => item.id === wikiId || !graph.byWikiId.has(item.id) || graph.byWikiId.get(item.id)?.id === previous?.id)
      .sort((a, b) => collator.compare(a.payload.title, b.payload.title))
      .map((item) => ({ value: item.id, label: item.payload.title }));
    // A linked article the reader can't open (or without the codex) keeps its value
    if (wikiId && !options.some((option) => option.value === wikiId)) options.unshift({ value: wikiId, label: dictionary.worldEdit.wikiHidden });
    return [{ value: '', label: dictionary.worldEdit.wikiNone }, ...options];
  }, [props.wiki, props.lang, graph, wikiId, previous?.id, dictionary.worldEdit.wikiHidden, dictionary.worldEdit.wikiNone]);

  /** What the chosen type has; the rest was entered for another one */
  const own: WorldTies = isGroup ? { ...ties, member: [] } : isPerson ? { ...NO_TIES, places: ties.places, member: ties.member } : NO_TIES;
  const submit = () => {
    if (!title.trim()) return setError(labels.titleRequired);
    if (previous && !isGroup && !isPerson && parentId && (parentId === previous.id || descendantIds(graph, previous.id).has(parentId))) return setError(dictionary.worldEdit.parentLoop);
    if (previous && own.partOf && (own.partOf === previous.id || wayTo(groups, own.partOf).some(({ id }) => id === previous.id))) return setError(dictionary.worldEdit.groupLoop);
    void run(() => props.onSave({ title, type, parentId, summary, wikiId: wikiId || null, visibility, ties: own, ...(isGroup ? { rankMarks } : {}) }, previous, personLinksToSave(storedLinks, editedLinks, isPerson)));
  };
  const marks = useMemo(() => {
    const [bearers, open] = previous ? [hiddenRanks(previous, groups.byId.values()), openlyBorne(previous.id, groups.byId.values())] : [null, null];
    return { isHidden: (rank: string) => rankMarks.get(rank) ?? bearers?.(rank) ?? false, isBorne: (rank: string) => open?.has(rank) ?? false };
  }, [previous, groups, rankMarks]);
  const pickerLabels = { ...labels, none: isGroup ? dictionary.worldEdit.noGroup : t.topLevel };

  return (
    <FormFrame title={previous ? dictionary.worldEdit.editTitle : t.newEntry} busy={busy} error={error} dictionary={dictionary} onSubmit={submit} onCancel={props.onCancel}>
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
      {!isGroup && !isPerson && <WorldPicker label={labels.parent} graph={graph} value={parentId} onChange={setParentId} kind="place" labels={pickerLabels} types={dictionary.codex.types} />}
      {isGroup && <WorldPicker label={dictionary.worldEdit.partOfGroup} graph={graph} value={ties.partOf} taken={previous ? [previous.id] : []} onChange={(partOf) => setTies({ ...ties, partOf })} kind="group" labels={pickerLabels} types={dictionary.codex.types} />}
      {(isGroup || isPerson) && <PlacesField graph={graph} dictionary={dictionary} places={ties.places} seat={isGroup ? ties.seat : undefined} onChange={(places, seat) => setTies({ ...ties, places, seat })} />}
      {isPerson && <MembershipsField graph={graph} dictionary={dictionary} member={ties.member} hidden={visibility === 'gm'} ranksOf={ranksOf(graph, groups)} onChange={(member) => setTies({ ...ties, member })} />}
      {isGroup && <RanksField dictionary={dictionary} ranks={ties.ranks} marks={visibility === 'gm' ? null : marks} onMark={(rank, hidden) => setRankMarks(new Map(rankMarks).set(rank, hidden))} onChange={(ranks) => setTies({ ...ties, ranks })} />}
      <TextField label={t.summary} value={summary} onChange={setSummary} rows={4} maxLength={WORLD_LIMITS.summary} showCounter />
      {(props.wiki || wikiId) && <SelectField label={dictionary.worldEdit.wiki} value={wikiId} options={wikiOptions} onChange={setWikiId} hint={dictionary.worldEdit.wikiHint} />}
      {props.links && isPerson && <PersonLinkFields labels={dictionary.world.combat} data={props.links} value={editedLinks ?? storedLinks ?? NO_PERSON_LINKS} onChange={setEditedLinks} />}
    </FormFrame>
  );
}
