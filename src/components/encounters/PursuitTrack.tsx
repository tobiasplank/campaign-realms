/**
 * The distance track of a running pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): everyone's picture where it runs, the feet between them,
 * free sprints as dots and the line from which hiding becomes possible. It
 * lies upon the painting of its surroundings, which begins behind the head of
 * the page (redesign, stage 7).
 * What it shows is computed in trackView.ts. The surroundings behind it come
 * from a pack with all of them, asked for also where none are chosen, so the
 * server never learns which ones ([SEC-1]).
 */
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import '../../i18n/parts/chase';
import '../../i18n/parts/encounters';
import type { ArtId } from '../../lib/art';
import type { Surroundings } from '../../lib/encounters/events';
import { huntersOf } from '../../lib/encounters/pursuitState';
import type { FightReader } from '../../lib/encounters/reader';
import type { EncounterState, TrackRunner } from '../../lib/encounters/state';
import { figureNumbers, hidingLine, layoutTrack, lineBeside, trackFigures, type TrackFigure } from '../../lib/encounters/trackView';
import { artPicturePath } from '../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Icon from '../base/Icon';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

const ART: Record<Surroundings, ArtId> = {
  town: 'banner-city',
  market: 'banner-market',
  village: 'banner-village',
  outpost: 'banner-outpost',
  indoors: 'banner-indoors',
  forest: 'banner-forest',
  road: 'banner-road',
  swamp: 'banner-swamp',
  desert: 'banner-desert',
  snow: 'banner-ice',
  mountains: 'banner-mountains',
  caves: 'banner-underdark',
  coast: 'banner-coast',
};

/** Room of the running direction at the end of the line, which the name of the hiding line keeps clear */
const DIRECTION = 118;
/** Width the name of the hiding line takes, about */
const HIDING_NAME = 160;

/** Below this width figures stand closer; long names take two lines everywhere */
const NARROW = 560;
const FIGURE = { wide: 118, narrow: 92, height: 150, narrowHeight: 134 };
const MORE_DOTS = 8;

/** Free sprints left and used */
export function Breath({ runner, dictionary }: { runner: Pick<TrackRunner, 'breath' | 'sprints'>; dictionary: TranslationDictionary }) {
  const used = Math.min(runner.sprints, runner.breath);
  const left = runner.breath - used;
  return (
    <span className="realm-chase-breath">
      {runner.breath > MORE_DOTS ? <span aria-hidden="true" className="text-2xs">{`${left}/${runner.breath}`}</span> : Array.from({ length: runner.breath }, (_, index) => <i key={index} data-used={index >= left ? 'true' : undefined} aria-hidden="true" />)}
      <span className="sr-only">{formatMessage(dictionary.chase.breathLeft, { left, max: runner.breath })}</span>
    </span>
  );
}

interface PursuitTrackProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  state: EncounterState;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** The reader's own characters: distances are told from the first of them */
  you: FightReader;
  /** Who acts right now */
  acting: string | null;
  onSelect: (pid: string) => void;
}

export default function PursuitTrack({ dictionary, lang, state, portraits, you, acting, onSelect }: PursuitTrackProps) {
  const t = dictionary.chase;
  const surroundings = state.track?.surroundings;
  const painting = useSrdPicture('place', surroundings && artPicturePath(ART[surroundings]));
  const place = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = place.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const figures = useMemo(() => trackFigures(state), [state]);
  const track = state.track;
  if (!track) return null;
  const feet = (value: number) => formatMeasure(value, 'foot', lang);
  const size = { width: width < NARROW ? FIGURE.narrow : FIGURE.wide, height: width < NARROW ? FIGURE.narrowHeight : FIGURE.height };
  const layout = figures.length > 0 && width > 0 ? layoutTrack(figures.map((figure) => figure.runner.position), width, size.width) : null;
  const ground = (layout?.lanes ?? 1) * size.height;
  const hiding = hidingLine(state, figures);
  const hidingAt = layout && hiding !== null ? layout.at(hiding) : null;

  const own = track.runners.find((runner) => runner.out === null && you.has(runner.pid)) ?? null;
  const nameOf = ({ members }: TrackFigure): string => {
    if (members.some((item) => you.has(item.pid))) return dictionary.encounters.attack.log.you;
    const group = figureNumbers(members);
    if (!group) return members[0].name;
    const { stem, numbers, range } = group;
    return range ? formatMessage(t.figureRange, { stem, from: numbers[0], to: numbers[numbers.length - 1] }) : formatMessage(t.figureList, { stem, numbers: new Intl.ListFormat(lang, { type: 'conjunction' }).format(numbers.map(String)) });
  };
  /** Feet between a quarry and the closest who hunts it; null when nobody does */
  const leadOf = (runner: TrackRunner): number | null => {
    const hunters = huntersOf(track, runner.pid);
    const behind = track.runners.filter((other) => other.out === null && hunters.includes(other.pid)).map((other) => runner.position - other.position);
    return behind.length > 0 ? Math.min(...behind) : null;
  };
  const standing = ({ members, runner, role, behind, held }: TrackFigure): string => {
    if (held) return t.held;
    if (role === null) return t.wayside;
    if (own && !members.some((item) => you.has(item.pid))) {
      const apart = runner.position - own.position;
      return apart === 0 ? t.besideYou : formatMessage(apart > 0 ? t.aheadOfYou : t.behindYou, { distance: feet(Math.abs(apart)) });
    }
    if (role === 'quarry') {
      const lead = leadOf(runner);
      return lead === null ? t.flees : lead > 0 ? formatMessage(t.lead, { distance: feet(lead) }) : t.caughtUp;
    }
    // Nobody flees any more
    if (behind === null) return t.pursues;
    if (behind === 0) return t.caughtUp;
    return formatMessage(behind > 0 ? t.behind : t.ahead, { distance: feet(Math.abs(behind)) });
  };

  return (
    <section className="realm-chase-track" aria-label={t.track}>
      {painting && (
        <div className="realm-chase-art" style={{ '--realm-chase-ground': `${ground}px` } as CSSProperties} aria-hidden="true">
          <img src={painting} alt="" />
        </div>
      )}
      <div ref={place} className="relative" style={{ height: ground + (width < NARROW ? 38 : 52) }}>
        {layout && (
          <>
            {hidingAt !== null && hidingAt >= 0 && (
              <>
                {lineBeside(layout, hidingAt, size).map(({ top, height }) => (
                  <div key={top} className="realm-chase-hiding" style={{ left: hidingAt, top, height }} />
                ))}
                <p className="realm-chase-hiding__name realm-on-picture" style={{ top: ground + 14, ...(hidingAt > HIDING_NAME ? { right: Math.max(width - hidingAt - HIDING_NAME / 2, DIRECTION) } : { left: 0 }) }}>
                  {formatMessage(t.hiding, { distance: feet(track.rules.escapeFeet) })}
                  <span className="sr-only">. {t.hidingHint}</span>
                </p>
              </>
            )}
            <ul>
              {figures.map((figure, index) => {
                const { members, runner, role, front } = figure;
                const { x, lane } = layout.places[index];
                const name = nameOf(figure);
                const text = standing(figure);
                return (
                  <li key={members[0].pid} aria-current={members.some((item) => item.pid === acting) ? 'step' : undefined}>
                    <button
                      type="button"
                      className="realm-chase-figure"
                      style={{ left: x, top: (layout.lanes - 1 - lane) * size.height, width: size.width }}
                      aria-label={formatMessage(t.openFigure, { name, state: front ? `${text}, ${t.front}` : text })}
                      onClick={() => onSelect(members[0].pid)}
                    >
                      <span className="relative inline-flex">
                        <CombatantAvatar combatant={members[0]} portraits={portraits} size="md" className="realm-chase-figure__face" />
                        {members.length > 1 && <b className="realm-chase-figure__count">{formatMessage(t.count, { count: members.length })}</b>}
                      </span>
                      <span className="realm-chase-figure__text realm-on-picture">
                        <span className="realm-chase-figure__name">{name}</span>
                        <span className={`whitespace-nowrap ${figure.held ? 'text-warning' : ''}`}>{text}</span>
                        {role && <Breath runner={runner} dictionary={dictionary} />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="realm-chase-ground" style={{ top: ground }} />
            <p className="realm-chase-direction realm-on-picture" style={{ top: ground + 14 }}>
              {t.direction}
              <Icon name="arrow-right" />
            </p>
          </>
        )}
      </div>
    </section>
  );
}
