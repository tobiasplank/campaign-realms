/**
 * Where an organization, a person or a character belongs, in the form
 * (ties.ts): places with a seat, memberships with a rank, and the order of an
 * organization's ranks. For DM roles; comes with NodeForm.tsx.
 */
import { useState, type ReactNode } from 'react';
import Button from '../base/Button';
import ComboboxField from '../base/ComboboxField';
import Icon, { type IconName } from '../base/Icon';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import { WorldChoice } from './WorldPicker';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import '../../i18n/parts/worldEdit';
import { formatMessage } from '../../lib/ui/format';
import { signOf, worldPath, type WorldGraph, type WorldKind } from '../../lib/world';
import { TIE_LIMITS, type Membership } from '../../lib/world/ties';

interface FieldProps {
  graph: WorldGraph;
  dictionary: TranslationDictionary;
}

/** A button that brings out the register to choose from; what is chosen already is not offered again */
function AddFrom({ graph, dictionary, kind, label, taken, onAdd }: FieldProps & { kind: WorldKind; label: string; taken: readonly string[]; onAdd: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" icon="plus" className="-ml-2 justify-self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </Button>
      {open && (
        <div className="realm-surface p-3">
          <WorldChoice
            graph={graph}
            value={null}
            taken={taken}
            kind={kind}
            labels={dictionary.world}
            types={dictionary.codex.types}
            onChange={(id) => {
              if (id) onAdd(id);
              setOpen(false);
            }}
          />
        </div>
      )}
    </>
  );
}

const nameOf = (graph: WorldGraph, id: string, dictionary: TranslationDictionary) => graph.byId.get(id)?.payload.title ?? dictionary.world.unknown;

function Row({ icon, name, about, children }: { icon: IconName; name: string; about?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <Icon name={icon} className="shrink-0 text-fg-secondary" />
      <span className="min-w-0 flex-1 basis-32 break-words">
        <b>{name}</b>
        {about && <span className="block text-2xs text-fg-secondary">{about}</span>}
      </span>
      {children}
    </div>
  );
}

/** `seat`: undefined for persons, who have none */
export function PlacesField({ graph, dictionary, places, seat, onChange }: FieldProps & { places: readonly string[]; seat?: string | null; onChange: (places: string[], seat: string | null) => void }) {
  const t = dictionary.world.page;
  const drop = (id: string) => onChange(places.filter((other) => other !== id), seat === id ? null : (seat ?? null));
  return (
    <fieldset className="grid gap-2">
      <legend className="realm-field-label">{t.placesOf}</legend>
      {places.length > 0 && (
        <ul className="realm-surface realm-list-rule">
          {places.map((id) => {
            const name = nameOf(graph, id, dictionary);
            return (
              <li key={id} className="py-1 px-4">
                <Row icon="map-pin" name={name} about={worldPath(graph, id).slice(0, -1).map((node) => node.payload.title).join(' › ')}>
                  {seat !== undefined && places.length > 1 && (
                    <button type="button" className="realm-chip" aria-pressed={seat === id} aria-label={formatMessage(dictionary.worldEdit.makeSeat, { name })} onClick={() => onChange([...places], seat === id ? null : id)}>
                      {t.seat}
                    </button>
                  )}
                  <Button variant="ghost" icon="close" aria-label={formatMessage(dictionary.worldEdit.removeName, { name })} onClick={() => drop(id)} />
                </Row>
              </li>
            );
          })}
        </ul>
      )}
      {seat !== undefined && places.length > 1 && <p className="text-2xs text-fg-secondary">{dictionary.worldEdit.seatHint}</p>}
      {places.length < TIE_LIMITS.places && (
        // The first place of an organization is its seat until another one is
        <AddFrom graph={graph} dictionary={dictionary} kind="place" label={dictionary.worldEdit.addPlace} taken={places} onAdd={(id) => onChange([...places, id], seat === undefined ? null : places.length === 0 ? id : seat)} />
      )}
    </fieldset>
  );
}

interface RankFieldProps {
  dictionary: TranslationDictionary;
  ranks: readonly string[];
  value: string | undefined;
  onChange: (rank: string | undefined) => void;
}

/** A rank of the organization, or a new one */
export function RankField({ dictionary, ranks, value, onChange }: RankFieldProps) {
  const t = dictionary.world.page;
  const options = [{ value: '', label: t.noRank }, ...[...new Set([...ranks, ...(value ? [value] : [])])].map((rank) => ({ value: rank, label: rank }))];
  return (
    <ComboboxField
      label={t.rank}
      single
      options={options}
      value={[value ?? '']}
      onChange={([rank]) => onChange(rank || undefined)}
      searchLabel={dictionary.worldEdit.rankSearch}
      placeholder={dictionary.worldEdit.rankSearch}
      clearLabel={dictionary.worldEdit.memberClear}
      noMatches={dictionary.worldEdit.rankNone}
      create={{ label: dictionary.worldEdit.rankNew, onCreate: (query) => onChange(query.trim().slice(0, TIE_LIMITS.rank) || undefined) }}
    />
  );
}

interface SecretFieldProps {
  dictionary: TranslationDictionary;
  value: boolean;
  /** What only DM roles see anyway, by name; null when members see both */
  hidden: string | null;
  onChange: (secret: boolean) => void;
}

/** Whether only DM roles know of a membership */
export function SecretField({ dictionary, value, hidden, onChange }: SecretFieldProps) {
  if (hidden !== null) return <p className="text-2xs text-fg-secondary">{formatMessage(dictionary.worldEdit.secretAlways, { name: hidden })}</p>;
  return <Toggle checked={value} onChange={onChange} label={dictionary.worldEdit.secretMember} description={dictionary.worldEdit.secretHint} />;
}

export function MembershipsField({ graph, dictionary, member, hidden, ranksOf, onChange }: FieldProps & { member: readonly Membership[]; /** The entry itself is for DM roles */ hidden: boolean; ranksOf: (groupId: string) => readonly string[]; onChange: (member: Membership[]) => void }) {
  const t = dictionary.world.page;
  const change = (id: string, next: Partial<{ rank: string | undefined; secret: boolean }>) =>
    onChange(
      member.map((entry) => {
        if (entry.id !== id) return entry;
        const { rank, secret } = { rank: entry.rank, secret: entry.secret === true, ...next };
        return { id, ...(rank ? { rank } : {}), ...(secret ? { secret: true } : {}) };
      }),
    );
  return (
    <fieldset className="grid gap-2">
      <legend className="realm-field-label">{t.memberOf}</legend>
      {member.length > 0 && (
        <ul className="realm-surface realm-list-rule">
          {member.map(({ id, rank, secret }) => {
            const name = nameOf(graph, id, dictionary);
            const group = graph.byId.get(id);
            return (
              <li key={id} className="grid gap-2 px-4 pt-2 pb-4">
                <Row icon={group ? signOf(group) : 'flag'} name={name}>
                  <Button variant="ghost" icon="close" aria-label={formatMessage(dictionary.worldEdit.removeName, { name })} onClick={() => onChange(member.filter((entry) => entry.id !== id))} />
                </Row>
                <div className="grid items-end gap-x-5 gap-y-3 sm:grid-cols-2">
                  <RankField dictionary={dictionary} ranks={ranksOf(id)} value={rank} onChange={(next) => change(id, { rank: next })} />
                  {!hidden && <SecretField dictionary={dictionary} value={secret === true} hidden={graph.byId.get(id)?.visibility === 'gm' ? name : null} onChange={(next) => change(id, { secret: next })} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {member.length < TIE_LIMITS.member && <AddFrom graph={graph} dictionary={dictionary} kind="group" label={dictionary.worldEdit.addMembership} taken={member.map(({ id }) => id)} onAdd={(id) => onChange([...member, { id }])} />}
    </fieldset>
  );
}

/** `marks`: which ranks only DM roles know of, and those somebody bears openly, which can't be; null where the whole entry is for them */
interface RanksFieldProps {
  dictionary: TranslationDictionary;
  ranks: readonly string[];
  marks: { isHidden: (rank: string) => boolean; isBorne: (rank: string) => boolean } | null;
  onMark: (rank: string, hidden: boolean) => void;
  onChange: (ranks: string[]) => void;
}

export function RanksField({ dictionary, ranks, marks, onMark, onChange }: RanksFieldProps) {
  const [entered, setEntered] = useState('');
  const move = (index: number, by: -1 | 1) => {
    const next = [...ranks];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  const add = () => {
    const rank = entered.trim();
    if (rank && !ranks.includes(rank)) onChange([...ranks, rank]);
    setEntered('');
  };
  return (
    <fieldset className="grid gap-2">
      <legend className="realm-field-label">{dictionary.worldEdit.ranksTitle}</legend>
      <p className="text-2xs text-fg-secondary">{marks ? dictionary.worldEdit.ranksHint : dictionary.worldEdit.ranksOrder}</p>
      {ranks.length > 0 && (
        <ol className="realm-surface realm-list-rule">
          {ranks.map((rank, index) => (
            <li key={rank} className="flex items-center gap-1 py-1 px-4">
              {/* Without room beside the name the mark goes below it */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                <span className="min-w-24 flex-1 break-words">{rank}</span>
                {marks && !marks.isBorne(rank) && (
                  <button type="button" className="realm-chip" aria-pressed={marks.isHidden(rank)} aria-label={formatMessage(dictionary.worldEdit.hideRank, { name: rank })} onClick={() => onMark(rank, !marks.isHidden(rank))}>
                    {dictionary.world.page.gmOnly}
                  </button>
                )}
              </div>
              <Button variant="ghost" icon="arrow-up" disabled={index === 0} aria-label={formatMessage(dictionary.worldEdit.moveUp, { name: rank })} onClick={() => move(index, -1)} />
              <Button variant="ghost" icon="arrow-down" disabled={index === ranks.length - 1} aria-label={formatMessage(dictionary.worldEdit.moveDown, { name: rank })} onClick={() => move(index, 1)} />
              <Button variant="ghost" icon="close" aria-label={formatMessage(dictionary.worldEdit.removeName, { name: rank })} onClick={() => onChange(ranks.filter((other) => other !== rank))} />
            </li>
          ))}
        </ol>
      )}
      {ranks.length < TIE_LIMITS.ranks && (
        // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- Enter in the field adds the rank instead of sending the form; the button does the same
        <div
          className="flex flex-wrap items-end gap-3"
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
            event.preventDefault();
            add();
          }}
        >
          <div className="min-w-0 flex-1 basis-48">
            <TextField label={dictionary.worldEdit.rankName} value={entered} onChange={setEntered} maxLength={TIE_LIMITS.rank} />
          </div>
          <Button variant="ghost" icon="plus" disabled={!entered.trim()} onClick={add}>
            {dictionary.worldEdit.addRank}
          </Button>
        </div>
      )}
    </fieldset>
  );
}
