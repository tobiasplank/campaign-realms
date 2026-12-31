/**
 * Where an entry belongs, the same in the form of the register and in that of
 * its article (places and organizations, stage 3): what a place lies in, what
 * an organization is part of and where it is, where a person is and what they
 * belong to.
 */
import WorldPicker from './WorldPicker';
import { MembershipsField, PlacesField } from './TiesFields';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import '../../i18n/parts/worldEdit';
import { descendantIds, matchesKind, type WorldGraph, type WorldNode } from '../../lib/world';
import { NO_TIES, type WorldTies } from '../../lib/world/ties';
import { knownRanks, wayTo, type WorldView } from '../../lib/world/views';

/** What a type has; the rest was entered for another one */
export const tiesFor = (type: string, ties: WorldTies): WorldTies =>
  matchesKind(type, 'group') ? { ...ties, member: [] } : matchesKind(type, 'person') ? { ...NO_TIES, places: ties.places, member: ties.member } : NO_TIES;

/** Says why something can't lie in or be part of what was chosen: it would be inside itself */
export function loopIn(node: WorldNode | null, type: string, parentId: string | null, ties: WorldTies, graph: WorldGraph, groups: WorldView, dictionary: TranslationDictionary): string | null {
  if (!node) return null;
  if (matchesKind(type, 'place') && parentId && (parentId === node.id || descendantIds(graph, node.id).has(parentId))) return dictionary.worldEdit.parentLoop;
  const { partOf } = tiesFor(type, ties);
  return partOf && (partOf === node.id || wayTo(groups, partOf).some(({ id }) => id === node.id)) ? dictionary.worldEdit.groupLoop : null;
}

export const ranksOf = (graph: WorldGraph, groups: WorldView) => (groupId: string) => {
  const group = graph.byId.get(groupId);
  return group ? knownRanks(group, [...groups.byId.values()]) : [];
};

interface TieFieldsProps {
  type: string;
  /** The entry itself, which it can't belong to */
  node: WorldNode | null;
  graph: WorldGraph;
  groups: WorldView;
  dictionary: TranslationDictionary;
  parentId: string | null;
  ties: WorldTies;
  /** The entry is for DM roles */
  hidden: boolean;
  onParent: (parentId: string | null) => void;
  onTies: (ties: WorldTies) => void;
}

export default function TieFields({ type, node, graph, groups, dictionary, parentId, ties, hidden, onParent, onTies }: TieFieldsProps) {
  const isPerson = matchesKind(type, 'person');
  const isGroup = matchesKind(type, 'group');
  const labels = { ...dictionary.world, none: isGroup ? dictionary.worldEdit.noGroup : dictionary.world.page.topLevel };
  const picker = { graph, labels, types: dictionary.codex.types };
  return (
    <>
      {!isGroup && !isPerson && <WorldPicker {...picker} label={dictionary.world.parent} value={parentId} onChange={onParent} kind="place" />}
      {isGroup && <WorldPicker {...picker} label={dictionary.worldEdit.partOfGroup} value={ties.partOf} taken={node ? [node.id] : []} onChange={(partOf) => onTies({ ...ties, partOf })} kind="group" />}
      {(isGroup || isPerson) && <PlacesField graph={graph} dictionary={dictionary} places={ties.places} seat={isGroup ? ties.seat : undefined} onChange={(places, seat) => onTies({ ...ties, places, seat })} />}
      {isPerson && <MembershipsField graph={graph} dictionary={dictionary} member={ties.member} hidden={hidden} ranksOf={ranksOf(graph, groups)} onChange={(member) => onTies({ ...ties, member })} />}
    </>
  );
}
