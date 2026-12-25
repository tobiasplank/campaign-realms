/**
 * The distance track of a running pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): everyone's picture where it runs, the feet between them,
 * free sprints as dots and the line from which hiding becomes possible.
 * What it shows is computed in trackView.ts. The surroundings behind it come
 * from a pack with all of them, asked for also where none are chosen, so the
 * server never learns which ones ([SEC-1]).
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import '../../i18n/parts/chase';
import type { ArtId } from '../../lib/art';
import type { Surroundings } from '../../lib/encounters/events';
import type { EncounterState, TrackRunner } from '../../lib/encounters/state';
import { figureNumbers, hidingLine, layoutTrack, trackFigures, type TrackFigure } from '../../lib/encounters/trackView';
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
const DIRECTION = 112;

/** Below this width figures stand closer; long names take two lines everywhere */
const NARROW = 560;
const FIGURE = { wide: 118, narrow: 84, height: 146 };
/** From the top of a figure to the middle of its picture's foot */
const FACE = 52;
const MORE_DOTS = 8;

/** Free sprints left and used */
export function Breath({ runner, dictionary }: { runner: Pick<TrackRunner, 'breath' | 'sprints'>; dictionary: TranslationDictionary }) {
  const used = Math.min(runner.sprints, runner.breath);
  const left = runner.breath - used;
  return (
    <span className="realm-chase-breath">
      {runner.breath > MORE_DOTS ? <span aria-hidden="true" className="text-2xs">{`${left}/${runner.breath}`}</span> : Array.from({ length: runner.breath }, (_, index) => <i key={index} data-used={index < used ? 'true' : undefined} aria-hidden="true" />)}
      <span className="sr-only">{formatMessage(dictionary.chase.breathLeft, { left, max: runner.breath })}</span>
    </span>
  );
}

interface PursuitTrackProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  state: EncounterState;
  portraits: ReadonlyMap<string, CharacterPicture>;
  onSelect: (pid: string) => void;
}

export default function PursuitTrack({ dictionary, lang, state, portraits, onSelect }: PursuitTrackProps) {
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
  const size = { width: width < NARROW ? FIGURE.narrow : FIGURE.wide, height: FIGURE.height };
  const layout = figures.length > 0 && width > 0 ? layoutTrack(figures.map((figure) => figure.runner.position), width, size.width) : null;
  const ground = (layout?.lanes ?? 1) * size.height;
  const hiding = hidingLine(state, figures);
  const hidingAt = layout && hiding !== null ? layout.at(hiding) : null;

  const nameOf = ({ members }: TrackFigure): string => {
    const group = figureNumbers(members);
    if (!group) return members[0].name;
    const { stem, numbers, range } = group;
    return range ? formatMessage(t.figureRange, { stem, from: numbers[0], to: numbers[numbers.length - 1] }) : formatMessage(t.figureList, { stem, numbers: new Intl.ListFormat(lang, { type: 'conjunction' }).format(numbers.map(String)) });
  };
  const standing = ({ role, behind, held }: TrackFigure): string => {
    if (held) return t.held;
    if (role === null) return t.wayside;
    if (role === 'quarry') return t.flees;
    // Nobody flees any more
    if (behind === null) return t.pursues;
    if (behind === 0) return t.caughtUp;
    return formatMessage(behind > 0 ? t.behind : t.ahead, { distance: feet(Math.abs(behind)) });
  };

  return (
    <div className="space-y-2">
      <section className="rounded-xl border border-line-subtle bg-surface realm-chase-track" aria-label={t.track}>
        {painting && (
          <span className="realm-chase-track__art" data-surroundings={surroundings ?? undefined} aria-hidden="true">
            <img src={painting} alt="" />
          </span>
        )}
        {track.surroundings && <span className="realm-chase-track__foot" aria-hidden="true" />}
        <div ref={place} className="relative" style={{ height: ground + 54 }}>
          {layout && (
            <>
              {hidingAt !== null && hidingAt >= 0 && (
                <>
                  <div className="realm-chase-hiding" style={{ width: hidingAt, height: ground }} />
                  <span className="absolute inline-flex items-center gap-1 whitespace-nowrap text-2xs text-gold" style={hidingAt > 150 ? { top: ground + 30, right: Math.max(width - hidingAt, DIRECTION) } : { top: ground + 30, left: 0 }}>
                    {formatMessage(t.hiding, { distance: feet(track.rules.escapeFeet) })}
                  </span>
                </>
              )}
              {layout.places.map(({ x, lane }, index) => {
                const top = (layout.lanes - 1 - lane) * size.height;
                return <span key={`stem:${figures[index].members[0].pid}`} className="absolute w-px bg-line opacity-50" aria-hidden="true" style={{ left: x, top: top + FACE, height: ground - top - FACE }} />;
              })}
              <ul>
                {figures.map((figure, index) => {
                  const { members, runner, role, front } = figure;
                  const { x, lane } = layout.places[index];
                  const name = nameOf(figure);
                  const text = standing(figure);
                  return (
                    <li key={members[0].pid}>
                      <button
                        type="button"
                        className="realm-chase-figure"
                        data-role={role ?? undefined}
                        data-front={front ? 'true' : undefined}
                        style={{ left: x, top: (layout.lanes - 1 - lane) * size.height, width: size.width }}
                        aria-label={formatMessage(t.openFigure, { name, state: front ? `${text}, ${t.legend.front}` : text })}
                        onClick={() => onSelect(members[0].pid)}
                      >
                        <span className="realm-chase-figure__face relative inline-flex">
                          <CombatantAvatar combatant={members[0]} portraits={portraits} size="md" />
                          {members.length > 1 && <b className="realm-chase-figure__count">{formatMessage(t.count, { count: members.length })}</b>}
                        </span>
                        <span className="realm-chase-figure__text">
                          <span className="realm-chase-figure__name text-xs">{name}</span>
                          <span className={`whitespace-nowrap text-2xs ${figure.held ? 'text-warning' : 'text-fg-secondary'}`}>{text}</span>
                          {role && <Breath runner={runner} dictionary={dictionary} />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="absolute inset-x-0 h-0.75 rounded-full bg-fg-muted" style={{ top: ground }} />
              {layout.spots.map(({ x, feet: spot }) => (
                <span key={spot} className="absolute -mt-1 -ml-1.25 size-2.75 rounded-full bg-fg" style={{ left: x, top: ground }} />
              ))}
              {layout.spots.slice(1).map((spot, index) => {
                const before = layout.spots[index];
                return (
                  spot.x - before.x >= 46 && (
                    <span key={`gap:${spot.feet}`} className="absolute text-center font-semibold tabular-nums text-fg text-2xs" style={{ left: before.x, width: spot.x - before.x, top: ground + 9 }}>
                      {feet(spot.feet - before.feet)}
                    </span>
                  )
                );
              })}
              <span className="absolute right-0 inline-flex items-center gap-1 whitespace-nowrap text-2xs text-fg-muted" style={{ top: ground + 30 }}>
                {t.direction}
                <Icon name="arrow-right" />
              </span>
            </>
          )}
        </div>
      </section>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-fg-secondary">
        <span className="realm-chase-breath h-auto">
          <i aria-hidden="true" />
          {t.legend.free}
        </span>
        <span className="realm-chase-breath h-auto">
          <i data-used="true" aria-hidden="true" />
          {t.legend.used}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3.5 shrink-0 rounded border-3 border-line-gold" aria-hidden="true" />
          {t.legend.front}
        </span>
        {hiding !== null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-4 shrink-0 border-l-2 border-dashed border-line-gold" aria-hidden="true" />
            {t.legend.hiding}
          </span>
        )}
      </p>
    </div>
  );
}
