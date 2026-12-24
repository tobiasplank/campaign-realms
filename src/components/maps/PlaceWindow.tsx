/**
 * The window at a place (plan 09, building plan 6): picture, name, one or two
 * sentences, small numbers and the map of the place. It says the same whether
 * a map is hidden or missing.
 */
import { useEffect, useRef } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import Tag from '../base/Tag';
import { useWikiImage } from '../codex/useWikiImage';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/maps';
import { personsAt, shortText } from '../../lib/maps/overview';
import { formatMessage } from '../../lib/ui/format';
import type { WorldGraph, WorldNode } from '../../lib/world';
import '../../styles/maps.css';
import type { PlaceFacts } from './placeSources';

interface PlaceWindowProps {
  lang: Locale;
  node: WorldNode;
  graph: WorldGraph;
  /** Null while they load */
  facts: PlaceFacts | null;
  isDm: boolean;
  /** Opens the map of this place; null without one */
  onMap: (() => void) | null;
  onCreateMap: () => void;
  /** What DM roles can do with the place on this map */
  actions: ActionMenuItem[];
  onClose: () => void;
}

/** Places whose own map is a town map */
const TOWNS = ['city', 'village', 'street'];

export default function PlaceWindow({ lang, node, graph, facts, isDm, onMap, onCreateMap, actions, onClose }: PlaceWindowProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.maps.place;
  const root = useRef<HTMLDivElement>(null);
  const picture = useWikiImage(facts?.picture ?? null);
  useEffect(() => root.current?.focus({ preventScroll: true }), [node.id]);

  const { title, type, summary, parentId } = node.payload;
  const parent = parentId ? graph.byId.get(parentId) : undefined;
  const text = shortText(summary, lang);
  const persons = personsAt(graph, node.id);
  const numbers: { icon: IconName; count: number; one: string; many: string }[] = [
    { icon: 'area-shops', count: facts?.shops ?? 0, one: t.oneShop, many: t.shops },
    { icon: 'area-quests', count: facts?.quests ?? 0, one: t.oneQuest, many: t.quests },
    { icon: 'users', count: persons, one: t.onePerson, many: t.persons },
  ];
  const shown = numbers.filter(({ count }) => count > 0);
  const label = TOWNS.includes(type) ? t.townMap : t.placeMap;
  return (
    <div ref={root} className="realm-map-window" role="group" aria-label={title} tabIndex={-1} data-map-panel="">
      {picture && <img className="realm-map-window__picture" src={picture} alt="" />}
      <div className="realm-map-window__corner">
        {isDm && <ActionMenu label={formatMessage(t.menu, { name: title })} items={actions} />}
        <Button variant="ghost" size="sm" aria-label={t.close} title={t.close} onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      <div className="space-y-3 p-4">
        <div className={picture ? undefined : 'pr-20'}>
          <h2 className="font-serif text-xl font-bold text-gold wrap-anywhere">{title}</h2>
          <p className="flex flex-wrap items-center gap-2 text-xs text-fg-secondary">
            {[dictionary.codex.types[type], parent?.payload.title].filter(Boolean).join(' · ')}
            {isDm && node.visibility !== 'party' && <Tag variant="gold">{t.dmOnly}</Tag>}
          </p>
        </div>
        <p className={text ? 'text-sm text-fg' : 'text-sm text-fg-muted'}>{text || t.noText}</p>
        {shown.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-secondary">
            {shown.map(({ icon, count, one, many }) => (
              <li key={icon} className="flex items-center gap-1.5">
                <Icon name={icon} className="text-gold" />
                {count === 1 ? one : formatMessage(many, { count })}
              </li>
            ))}
          </ul>
        )}
        {onMap ? (
          <Button variant="primary" icon="map" fullWidth onClick={onMap}>
            {label}
          </Button>
        ) : isDm ? (
          <Button variant="secondary" icon="plus" fullWidth onClick={onCreateMap}>
            {t.createMap}
          </Button>
        ) : (
          <div className="space-y-1">
            <Button variant="secondary" icon="lock" fullWidth disabled aria-describedby="realm-map-none">
              {label}
            </Button>
            <p id="realm-map-none" className="text-2xs text-fg-muted">
              {t.noMap}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
