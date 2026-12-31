/**
 * Where an entry lies, what it belongs to and how it stands to others: a row
 * for each connection, changed in a dialog (redesign, plan
 * 20261230_plan_redesign_foundation.md). DM roles only.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import ComboboxField, { type ComboboxOption } from '../base/ComboboxField';
import Dialog from '../base/Dialog';
import Icon, { type IconName } from '../base/Icon';
import PictureRow from '../base/PictureRow';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import SecretScope from './SecretScope';
import type { AudienceOptions } from './AudiencePicker';
import { relationTone, typeName, type CodexLabels } from './shared';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import { formatMessage } from '../../lib/ui/format';
import { WIKI_LIMITS, WIKI_RELATIONS, type WikiLinks, type WikiRelation } from '../../lib/wiki/entry';
import type { WikiGraph, WikiItem } from '../../lib/wiki/graph';
import '../../styles/writing.css';
import '../../styles/campaign.css';

interface ConnectionsEditorProps {
  t: CodexLabels;
  dictionary: TranslationDictionary;
  links: WikiLinks;
  onChange: (links: WikiLinks) => void;
  graph: WikiGraph;
  /** Every entry but the edited one */
  others: readonly WikiItem[];
  options: AudienceOptions;
  /** Its entry in the world says where it belongs (EntryPlace.tsx): of the first three only what the entry can't say */
  relationsOnly: boolean;
}

/** What the dialog changes; `at` is the place of a relation in the list, null for a new one */
type Editing = { what: 'locatedIn' | 'memberOf' | 'partOf'; links: WikiLinks } | { what: 'relation'; at: number | null; relation: Partial<WikiRelation> };

const SIGNS: Record<'locatedIn' | 'memberOf' | 'partOf', IconName> = { locatedIn: 'map-pin', memberOf: 'users', partOf: 'flag' };

export default function ConnectionsEditor({ t, dictionary, links, onChange, graph, others, options, relationsOnly }: ConnectionsEditorProps) {
  const e = t.editor;
  const [editing, setEditing] = useState<Editing | null>(null);
  const relations = links.relations ?? [];

  // Entries with the same title are told apart by their type
  const entries: ComboboxOption[] = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of others) counts.set(item.payload.title, (counts.get(item.payload.title) ?? 0) + 1);
    return others.map((item) => ({ value: item.id, label: (counts.get(item.payload.title) ?? 0) > 1 ? `${item.payload.title} (${typeName(item.payload, t)})` : item.payload.title }));
  }, [others, t]);
  const labelOf = (id: string) => graph.byId.get(id)?.payload.title ?? null;
  /** An entry this member can't open keeps its place in the list */
  const nameOf = (id: string) => labelOf(id) ?? t.audience.unknown;

  const combo = { options: entries, labelOf, placeholder: e.searchEntries, clearLabel: dictionary.ui.clearSearch, removeLabel: e.remove, noMatches: e.noMatches };
  const close = () => setEditing(null);
  const apply = () => {
    if (!editing) return;
    if (editing.what !== 'relation') onChange(editing.links);
    else {
      const { id, kind = 'neutral', ...rest } = editing.relation;
      if (!id) return;
      const relation: WikiRelation = { ...rest, id, kind };
      onChange({ ...links, relations: editing.at === null ? [...relations, relation] : relations.map((entry, index) => (index === editing.at ? relation : entry)) });
    }
    close();
  };

  const fixed = [
    { what: 'locatedIn' as const, label: e.locatedIn, value: links.locatedIn ? [nameOf(links.locatedIn)] : [] },
    { what: 'memberOf' as const, label: e.memberOf, value: (links.memberOf ?? []).map(nameOf) },
    { what: 'partOf' as const, label: e.partOf, value: links.partOf ? [nameOf(links.partOf.id), links.partOf.rank].filter((text) => text !== undefined && text !== '') : [] },
  ].filter(({ value }) => !relationsOnly || value.length > 0);
  const rows = fixed.length + relations.length;
  const sign = (name: IconName) => <Icon name={name} className="mx-1 shrink-0 text-2xl" />;

  let title = e.addRelation;
  let fields = null;
  if (editing?.what === 'locatedIn') {
    title = e.locatedIn;
    fields = (
      <ComboboxField {...combo} label={e.place} searchLabel={e.place} value={editing.links.locatedIn ? [editing.links.locatedIn] : []} onChange={(value) => setEditing({ ...editing, links: { ...editing.links, locatedIn: value[0] } })} max={1} />
    );
  } else if (editing?.what === 'memberOf') {
    title = e.memberOf;
    fields = <ComboboxField {...combo} label={e.groups} searchLabel={e.groups} value={editing.links.memberOf ?? []} onChange={(value) => setEditing({ ...editing, links: { ...editing.links, memberOf: value } })} />;
  } else if (editing?.what === 'partOf') {
    const { partOf } = editing.links;
    title = e.partOf;
    fields = (
      <>
        <ComboboxField
          {...combo}
          label={e.group}
          searchLabel={e.group}
          value={partOf ? [partOf.id] : []}
          onChange={(value) => setEditing({ ...editing, links: { ...editing.links, partOf: value[0] ? { id: value[0], rank: partOf?.rank } : undefined } })}
          max={1}
        />
        {partOf && <TextField label={e.partRank} value={partOf.rank ?? ''} onChange={(rank) => setEditing({ ...editing, links: { ...editing.links, partOf: { id: partOf.id, rank } } })} maxLength={WIKI_LIMITS.label} />}
      </>
    );
  } else if (editing?.what === 'relation') {
    const { relation } = editing;
    const set = (patch: Partial<WikiRelation>) => setEditing({ ...editing, relation: { ...relation, ...patch } });
    if (editing.at !== null && relation.id) title = nameOf(relation.id);
    fields = (
      <>
        <ComboboxField {...combo} label={e.relationTo} searchLabel={e.relationTo} value={relation.id ? [relation.id] : []} onChange={(value) => set({ id: value[0] })} max={1} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label={e.relationKind} value={relation.kind ?? 'neutral'} options={WIKI_RELATIONS.map((value) => ({ value, label: t.relations[value] }))} onChange={(kind) => set({ kind })} />
          <TextField label={e.relationLabel} value={relation.label ?? ''} onChange={(label) => set({ label })} maxLength={WIKI_LIMITS.label} />
        </div>
        <SecretScope label={t.secrets.knownTo} audience={relation.audience} options={options} t={t} onChange={(audience) => set({ audience })} />
      </>
    );
  }

  return (
    <section className="space-y-2">
      <h2 className="realm-section-title">{e.connections}</h2>
      {rows > 0 && <ul className="realm-surface realm-list-rule realm-picture-rows">
        {fixed.map(({ what, label, value }) => (
          <PictureRow
            key={what}
            picture={sign(SIGNS[what])}
            name={label}
            detail={value.length > 0 ? value.join(', ') : e.none}
            end={
              <Button type="button" variant="ghost" size="sm" aria-haspopup="dialog" aria-label={formatMessage(e.changeOne, { name: label })} onClick={() => setEditing({ what, links })}>
                {e.change}
              </Button>
            }
          />
        ))}
        {relations.map((relation, at) => {
          const name = nameOf(relation.id);
          const tone = relationTone(relation.kind);
          return (
            <PictureRow
              key={`${relation.id}-${at}`}
              picture={sign(tone === 'bad' ? 'swords' : 'handshake')}
              name={name}
              detail={
                <>
                  <span className="realm-codex-regard" data-tone={tone}>
                    {relation.label || t.relations[relation.kind]}
                  </span>
                  {relation.audience && `, ${relation.audience === 'gm' ? t.list.dmOnly : t.list.limited}`}
                </>
              }
              onOpen={() => setEditing({ what: 'relation', at, relation })}
              end={
                <Button type="button" variant="ghost" icon="close" aria-label={formatMessage(e.removeRelation, { name })} onClick={() => onChange({ ...links, relations: relations.filter((_, index) => index !== at) })} />
              }
            />
          );
        })}
      </ul>}
      {relations.length < WIKI_LIMITS.relations && (
        <div className="flex justify-center">
          <Button type="button" variant="ghost" icon="plus" aria-haspopup="dialog" onClick={() => setEditing({ what: 'relation', at: null, relation: {} })}>
            {e.addRelation}
          </Button>
        </div>
      )}
      {editing && (
        <Dialog
          open
          title={title}
          onClose={close}
          closeLabel={dictionary.ui.close}
          footer={
            <>
              <Button type="button" variant="ghost" onClick={close}>
                {e.cancel}
              </Button>
              <Button type="button" variant="primary" onClick={apply} disabled={editing.what === 'relation' && (!editing.relation.id || (editing.relation.kind === 'custom' && !editing.relation.label?.trim()))}>
                {e.apply}
              </Button>
            </>
          }
        >
          <div className="min-h-72 space-y-5">{fields}</div>
        </Dialog>
      )}
    </section>
  );
}
