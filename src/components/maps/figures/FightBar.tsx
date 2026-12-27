/**
 * The bar of the running fight on an open map (plan
 * 20261227_plan_map_figures.md, section 4.1): round, whose turn it is, the
 * order as pictures and the way to the fight. It says nothing the page of the
 * fight doesn't show the same reader.
 */
import { useEffect, useRef } from 'react';
import Icon from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/encounters';
import '../../../i18n/parts/mapFigures';
import type { Fighter, FightOnMap } from '../../../lib/maps/figures/fight';
import type { FigureToken } from './FigureLayer';
import { formatMessage } from '../../../lib/ui/format';
import { scrollBehavior } from '../../../lib/ui/motion';
import { formatMeasure } from '../../../lib/ui/units';
import { healthText, turnText } from './fighterTexts';
import EndTurn from './EndTurn';
import FigureFace from './FigureFace';
import { useMovement } from './useMovement';
import type { LoadedEncounter } from '../../../lib/encounters/client';
import type { MapAccess } from '../OpenMapPage';
import type { Faces } from './useFaces';

interface FightBarProps {
  lang: Locale;
  access: MapAccess;
  isDm: boolean;
  fight: FightOnMap;
  loaded: LoadedEncounter;
  /** The newest state could not be loaded: readable, but nobody acts on it */
  stale: boolean;
  /** After an own event */
  onChanged: () => void;
  faces: Faces;
  tokens: readonly FigureToken[];
  /** Page of the fight */
  href: string;
  /** Opens the window of a figure on this map */
  onShow: (key: string) => void;
}

export default function FightBar({ lang, access, isDm, fight, loaded, stale, onChanged, faces, tokens, href, onShow }: FightBarProps) {
  const { encounters, mapFigures: { fight: t } } = getTranslations(lang);
  const { current, order, round, course } = fight;
  const movement = useMovement(access, loaded, current, isDm);
  const track = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const root = track.current;
    const entry = root?.querySelector<HTMLElement>('[aria-current="true"]');
    if (root && entry) root.scrollTo({ left: entry.offsetLeft - (root.clientWidth - entry.offsetWidth) / 2, behavior: scrollBehavior() });
  }, [current?.pid]);
  const nameOf = ({ characterId, name }: Fighter) => (characterId ? (faces.characters?.get(characterId)?.name ?? name) : name);
  return (
    <section className="realm-fight-bar realm-map-panel" aria-label={t.bar}>
      <Icon name="swords" className="shrink-0 text-accent" />
      <div className="realm-fight-bar__now" aria-live="polite">
        {round > 0 && <p className="text-xs text-fg-secondary">{formatMessage(encounters.run.round, { round })}</p>}
        <p className="text-sm font-semibold text-fg">{course === 'partly' ? encounters.run.partly.head : course === 'pursuit' ? encounters.pursuit.title : course === 'closing' ? encounters.pill.closing : !current ? encounters.run.notStarted : current.own && !isDm ? encounters.pill.ownTurn : formatMessage(t.turnOf, { name: nameOf(current) })}</p>
        {stale && fight.mayEnd && <p className="text-xs text-warning">{encounters.staleLocked}</p>}
        {movement !== null && <p className="text-xs text-fg-secondary">{formatMessage(t.movement, { distance: formatMeasure(movement, 'foot') })}</p>}
      </div>
      <ol ref={track} className="realm-fight-bar__order" aria-label={encounters.run.track.label}>
        {order.map((fighter) => {
          const token = tokens.find((one) => one.fighter === fighter);
          const face = <FigureFace kind={fighter.characterId ? 'character' : 'fighter'} face={fighter.characterId ? (faces.characters?.get(fighter.characterId) ?? null) : null} image={fighter.image} hidden={fighter.hidden && !fighter.image} />;
          const says = [nameOf(fighter), turnText(lang, fighter), healthText(lang, fighter)].filter(Boolean).join(' · ');
          return (
            <li key={fighter.pid} data-camp={fighter.camp} data-down={fighter.down || undefined} aria-current={fighter.turn === 'now' ? 'true' : undefined}>
              {token ? (
                <button type="button" title={says} aria-label={says} onClick={() => onShow(token.key)}>
                  {face}
                </button>
              ) : (
                <span title={says}>
                  {face}
                  <span className="sr-only">{says}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <div className="realm-fight-bar__buttons">
        {fight.mayEnd && loaded.encounter && <EndTurn lang={lang} access={access} loaded={{ ...loaded, encounter: loaded.encounter }} stale={stale} onChanged={onChanged} />}
        <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href}>
          <Icon name="arrow-right" />
          {t.toFight}
        </a>
      </div>
    </section>
  );
}
