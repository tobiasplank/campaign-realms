/**
 * What stands beside and below the name of an entry in every list of the
 * world register: its type or rank, and in one line more the organizations of
 * a person or the places of an organization, whichever the view does not show
 * itself (views.ts).
 */
import type { ReactNode } from 'react';
import Icon from '../base/Icon';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { matchesKind, signOf, type WorldGraph, type WorldNode } from '../../lib/world';
import { shownMemberships, shownPlaces } from '../../lib/world/shown';
import type { Membership } from '../../lib/world/ties';
import type { WorldViewKind } from '../../lib/world/views';
import '../../styles/world.css';

/** More places than these are counted */
const PLACES_NAMED = 2;

const gmOnly = (hidden: boolean, dictionary: TranslationDictionary) => (hidden ? dictionary.world.page.gmOnlyShort : undefined);
const joined = (parts: (string | undefined)[]) => parts.filter(Boolean).join(', ');

/** Its type, what the caller adds, and that only DM roles see it; that somebody is a person their picture says */
export const entryFacts = (node: WorldNode, dictionary: TranslationDictionary, ...more: (string | undefined)[]): string =>
  joined([node.character ? dictionary.world.page.character : node.payload.type === 'person' ? undefined : dictionary.codex.types[node.payload.type], ...more, gmOnly(node.visibility !== 'party', dictionary)]);

/** The same below an organization: who somebody is there */
export const memberFacts = (node: WorldNode, { rank, secret }: Membership, dictionary: TranslationDictionary): string =>
  joined([node.character ? dictionary.world.page.character : undefined, rank ?? (node.character ? undefined : dictionary.world.page.member), gmOnly(secret === true || node.visibility !== 'party', dictionary)]);

export const placesInWords = (places: readonly WorldNode[], dictionary: TranslationDictionary): string =>
  places.length > PLACES_NAMED ? formatMessage(dictionary.world.page.placesMore, { place: places[0].payload.title, count: places.length - 1 }) : places.map((place) => place.payload.title).join(', ');

interface EntryNotesProps {
  node: WorldNode;
  graph: WorldGraph;
  /** What the view shows itself needs no words; without a view both are named */
  kind: WorldViewKind | null;
  dictionary: TranslationDictionary;
  /** Shown when there is nothing else to say */
  otherwise?: ReactNode;
}

/** The line below the name; nothing where there is nothing to say */
export default function EntryNotes({ node, graph, kind, dictionary, otherwise }: EntryNotesProps) {
  const groups = kind === 'organizational' ? [] : shownMemberships(node, null, graph);
  const places = kind === 'geographic' ? [] : shownPlaces(node, graph);
  if (groups.length + places.length === 0) return otherwise ? <span className="realm-entry-notes">{otherwise}</span> : null;
  return (
    <span className="realm-entry-notes">
      {places.length > 0 && (
        <span>
          <Icon name="map-pin" /> {placesInWords(places, dictionary)}
        </span>
      )}
      {groups.map(({ group, gmOnly: hidden }) => (
        <span key={group.id}>
          <Icon name={signOf(group)} /> {joined([group.payload.title, gmOnly(hidden, dictionary)])}
        </span>
      ))}
    </span>
  );
}

/** Of somebody who belongs nowhere in this view: what is known instead, at least that it is a person */
export function LooseNotes(props: Omit<EntryNotesProps, 'otherwise'>) {
  const { node, kind, dictionary } = props;
  const facts = entryFacts(node, dictionary);
  const isPerson = matchesKind(node.payload.type, 'person');
  return (
    <>
      {facts && <span className="realm-picture-rows__detail">{facts}</span>}
      {isPerson && <EntryNotes {...props} otherwise={facts ? undefined : kind === 'organizational' ? dictionary.world.page.loose : dictionary.codex.types.person} />}
    </>
  );
}
