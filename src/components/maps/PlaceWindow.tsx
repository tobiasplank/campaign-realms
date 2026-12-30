/**
 * The window at a place (plan 09, building plan 6; redesign, stage 8):
 * picture, one or two sentences, and the ways on from here: its shops,
 * offered quests, persons and the map of the place. Players read that a map
 * is still locked, and nothing where there is none.
 */
import Button from '../base/Button';
import { useWikiImage } from '../codex/useWikiImage';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/maps';
import { areaPath } from '../../lib/campaign/navigation';
import { personsAt, shortText } from '../../lib/maps/overview';
import { formatMessage } from '../../lib/ui/format';
import type { WorldGraph, WorldNode } from '../../lib/world';
import { MapPanel, MapRow } from './MapPage';
import type { Named, PlaceFacts } from './placeSources';

interface PlaceWindowProps {
  lang: Locale;
  publicId: string;
  node: WorldNode;
  graph: WorldGraph;
  /** Null while they load */
  facts: PlaceFacts | null;
  /** The map of this place; null without one, or when the reader can't see it */
  map: { title: string; /** Players don't see it (DM roles) */ hidden: boolean; open: () => void } | null;
  /** There is a map of this place, also when the reader can't see it */
  hasMap: boolean;
  /** What DM roles do with the place on this map; missing for players */
  dm?: { busy: boolean; onMove: () => void; onRemove: () => void; onAddMap: () => void };
  onClose: () => void;
}

/** Names told before the rest is only counted */
const TOLD = 2;

export default function PlaceWindow({ lang, publicId, node, graph, facts, map, hasMap, dm, onClose }: PlaceWindowProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.maps.place;
  const picture = useWikiImage(facts?.picture ?? null);
  const { title, type, summary, parentId } = node.payload;
  const parent = parentId ? graph.byId.get(parentId) : undefined;
  const text = shortText(summary, lang);
  const persons = personsAt(graph, node.id).map(({ id, payload }) => ({ id, name: payload.title }));
  const { shops = [], quests = [] } = facts ?? {};
  const names = (all: readonly Named[]) => {
    const told = all.slice(0, all.length === TOLD + 1 ? TOLD + 1 : TOLD).map(({ name }) => name);
    const rest = all.length - told.length;
    // Only what stands at the end needs an "and"
    return rest > 0 ? formatMessage(t.more, { names: told.join(', '), count: rest }) : told.join(', ');
  };
  /** A single one opens at once */
  const linked = (area: 'shops' | 'quests', key: string, all: readonly Named[]) => `${areaPath(publicId, area)}${all.length === 1 ? `?${key}=${all[0].id}` : ''}`;
  const rows = [
    shops.length > 0 && <MapRow key="shops" icon="area-shops" title={t.shops} line={names(shops)} href={linked('shops', 'shop', shops)} />,
    quests.length > 0 && <MapRow key="quests" icon="area-quests" title={t.quests} line={names(quests)} href={linked('quests', 'quest', quests)} />,
    persons.length > 0 && <MapRow key="persons" icon="users" title={t.persons} line={names(persons)} href={areaPath(publicId, 'world')} />,
    map ? <MapRow key="map" icon="map" title={t.ownMap} line={map.hidden ? formatMessage(t.mapHidden, { title: map.title }) : map.title} onClick={map.open} /> : hasMap && !dm ? <MapRow key="map" icon="lock" title={t.ownMap} line={t.mapLocked} /> : dm && <MapRow key="map" icon="plus" title={t.createMap} onClick={dm.onAddMap} />,
  ].filter(Boolean);
  return (
    <MapPanel title={title} closeLabel={t.close} onClose={onClose} id={node.id}>
      {picture && <img className="realm-map-sheet__picture realm-painted-picture" src={picture} alt="" />}
      <div className="space-y-1">
        <p className="text-xs text-fg-secondary">{[dictionary.codex.types[type], parent?.payload.title, dm && node.visibility !== 'party' && dictionary.maps.open.hiddenPlace].filter(Boolean).join(' · ')}</p>
        <p className={text ? 'text-fg' : 'text-fg-secondary'}>{text || t.noText}</p>
      </div>
      {rows.length > 0 && <div className="realm-surface realm-list-rule px-4">{rows}</div>}
      {dm && (
        <div className="flex flex-wrap gap-x-5">
          <Button variant="ghost" icon="map-pin" disabled={dm.busy} onClick={dm.onMove}>
            {t.move}
          </Button>
          <Button variant="danger" disabled={dm.busy} onClick={dm.onRemove}>
            {t.remove}
          </Button>
        </div>
      )}
    </MapPanel>
  );
}
