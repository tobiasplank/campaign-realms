/** Planning a journey over the roads the reader knows (plan 10, phase 3). Everything of it stays in their browser. */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import ChoiceRows from '../../base/ChoiceRows';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import { mapIcon } from '../../../lib/icons/maps';
import { PACES, TERRAINS } from '../../../lib/rules/srd521/travel';
import { dayOf, flies, floats, hasPace, MEANS, modeOf, namesAlong, planJourney, terrainsOf, type Means } from '../../../lib/maps/network/plan';
import { isWaterway } from '../../../lib/maps/network/roads';
import { milesAlong, ownWay, type MapScale, type Route } from '../../../lib/maps/network/route';
import type { StoredMeans } from '../../../lib/maps/travel/meansStore';
import { layOut } from '../../../lib/maps/travel/schedule';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { scrollBehavior } from '../../../lib/ui/motion';
import { useWide } from '../../../lib/ui/useWide';
import { MapPanel, MapRow } from '../MapPage';
import { meansDetail, milesText, roadName, timeText } from './roadTexts';
import type { Picking, Roads, Stop } from './useRoads';

interface RoutePanelProps {
  lang: Locale;
  roads: Roads;
  /** Means of travel the campaign made up, as far as the reader knows them */
  own: readonly StoredMeans[];
  scale: MapScale | null;
  /** Opens the grid and scale of the map (DM roles) */
  onScale?: () => void;
  onClose: () => void;
}

/** Stops on the way */
const VIA_MAX = 5;
const [NONE, MAP, SPOT] = ['', 'map', 'spot'];
const MOST_NIGHTS_NAMED = 1;
/** A way this much longer than the straight line is worth a word */
const DETOUR = 1.4;

export default function RoutePanel({ lang, roads: tool, own: ownMeans, scale, onScale, onClose }: RoutePanelProps) {
  const all = getTranslations(lang).mapRoads;
  const t = all.route;
  const noteId = useId();
  const { roads, places, trip, change, setStop, stops, setWays, setMode, canEdit } = tool;
  const { lines, bridges, hidden } = roads;
  const [wanted, setWanted] = useState('0');
  const water = lines.some(({ kind }) => isWaterway(kind));
  const terrains = useMemo(() => TERRAINS.filter((terrain) => terrainsOf(lines).includes(terrain)), [lines]);
  // Means that were deleted or taken back are gone from the plan, too
  const means: Means = ownMeans.find((one) => one.means.id === trip.means)?.means ?? MEANS.find((one) => one === trip.means) ?? 'foot';
  const mode = modeOf(means, trip.pace);

  const spots = stops.filter((stop) => stop !== null);
  const complete = stops[0] !== null && stops.at(-1) !== null;
  const same = complete && spots.length === 2 && spots[0].x === spots[1].x && spots[0].y === spots[1].y;
  const asked = JSON.stringify([spots.map(({ x, y }) => [x, y]), complete, trip, means]);
  const routes = useMemo((): { route: Route; own: boolean }[] => {
    if (!scale) return [];
    const avoid = { water: trip.avoidWater, terrains: trip.avoid, lines: trip.avoidHidden ? [...hidden] : [] };
    const found = complete && !same ? planJourney({ lines, bridges, stops: spots, scale, means, pace: trip.pace, avoid }) : [];
    const own = trip.own.length > 1 ? [ownWay(trip.own, trip.ownTerrain, scale, mode)] : [];
    return [...found.map((route) => ({ route, own: false })), ...own.map((route) => ({ route, own: true }))];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `asked` stands for the trip and its spots, which are new objects at every render
  }, [asked, lines, bridges, hidden, scale]);
  // Another question: the quickest way is chosen again
  useEffect(() => setWanted(trip.own.length > 1 && !complete ? 'own' : '0'), [asked]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new question chooses anew
  const chosen = Math.max(0, wanted === 'own' ? routes.findIndex(({ own }) => own) : Math.min(Number(wanted), routes.length - 1));
  useEffect(() => {
    setWays({ routes: routes.map(({ route }) => route), chosen });
  }, [routes, chosen, setWays]);
  useEffect(() => () => setWays({ routes: [], chosen: 0 }), [setWays]);
  // On phones the answer lies below the questions
  const wide = useWide();
  const answer = useRef<HTMLDivElement>(null);
  const answered = routes.length > 0;
  useEffect(() => {
    const sheet = answer.current?.closest('[data-map-side]');
    if (!answered || wide || !answer.current || !sheet) return;
    // Only the sheet: `scrollIntoView` would move the page below it too
    sheet.scrollBy({ top: answer.current.getBoundingClientRect().top - sheet.getBoundingClientRect().top - 16, behavior: scrollBehavior() });
  }, [answered, wide]);

  const nameOf = (id: string) => lines.find((line) => line.id === id)?.name;
  const titleOf = ({ route, own }: { route: Route; own: boolean }, index: number): string => {
    if (own) return t.ownWay;
    if (flies(means)) return t.straight;
    const names = namesAlong(route, nameOf);
    return names.length > 0 ? new Intl.ListFormat(lang).format(names) : formatMessage(t.way, { number: index + 1 });
  };
  const daysOf = (route: Route): string => {
    const day = dayOf(route, means);
    const nights = layOut(route.minutes, day).length - 1;
    if (nights === 0) return t.oneDay;
    if (day.travel === 24 * 60) return t.nonstop;
    return formatMessage(nights === MOST_NIGHTS_NAMED ? t.twoDays : t.manyDays, { days: nights + 1, nights });
  };
  const detailOf = (route: Route): string => formatMessage(t.detail, { length: milesText(route.miles, lang), time: timeText(route.minutes, lang) });

  const sorted = [...places].sort((a, b) => compareLabels(a.name, b.name, lang));
  const stopField = (at: Exclude<Picking, 'own'>, stop: Stop | null, label: string) => (
    <SelectField
      className="min-w-0 flex-1"
      label={label}
      value={stop === null ? NONE : 'point' in stop ? SPOT : stop.nodeId}
      options={[
        ...(stop === null ? [{ value: NONE, label: t.choose }] : []),
        ...(stop && 'point' in stop ? [{ value: SPOT, label: t.point }] : []),
        { value: MAP, label: t.pick },
        ...sorted.map(({ nodeId, name }) => ({ value: nodeId, label: name })),
      ]}
      onChange={(value) => (value === MAP ? setMode({ kind: 'plan', picking: at }) : value !== NONE && value !== SPOT && setStop(at, { nodeId: value }))}
    />
  );
  const meansHint = means === 'mount' ? t.mountHint : flies(means) ? t.airHint : floats(means) ? t.vesselHint : undefined;
  const now = routes[chosen];
  // Straight between spots the reader sees, so it tells of no hidden road
  const straight = scale && complete && !same && !floats(means) && trip.own.length < 2 ? milesAlong(scale, spots) : null;
  const detour = straight !== null && straight > 0 && now && !now.own && now.route.miles >= straight * DETOUR;
  const drawOwn = () => {
    change({ own: [] });
    setMode({ kind: 'plan', picking: 'own' });
  };
  const hoursADay = now ? dayOf(now.route, means).travel / 60 : 24;
  return (
    <MapPanel title={t.title} closeLabel={all.close} onClose={onClose} id="route">
      <Button variant="ghost" size="sm" icon="arrow-left" className="self-start justify-self-start" onClick={() => setMode({ kind: 'list', picked: null })}>
        {all.road.back}
      </Button>
      {!scale ? (
        <Alert
          tone="info"
          action={
            onScale && (
              <Button variant="ghost" onClick={onScale}>
                {t.setScale}
              </Button>
            )
          }
        >
          {t.noScale} {!canEdit && t.noScalePlayer}
        </Alert>
      ) : (
        <>
          <div className="space-y-3">
            {stopField('from', trip.from, t.from)}
            {trip.via.map((stop, index) => (
              <div key={index} className="flex items-end gap-1">
                {stopField(index, stop, formatMessage(t.via, { number: index + 1 }))}
                <Button variant="ghost" aria-label={formatMessage(t.removeVia, { number: index + 1 })} title={formatMessage(t.removeVia, { number: index + 1 })} onClick={() => change({ via: trip.via.filter((_, other) => other !== index) })}>
                  <Icon name="close" />
                </Button>
              </div>
            ))}
            {stopField('to', trip.to, t.to)}
            <div className="flex flex-wrap gap-x-4">
              <Button variant="ghost" size="sm" icon="swap" disabled={trip.from === null && trip.to === null} onClick={() => change({ from: trip.to, to: trip.from, via: [...trip.via].reverse() })}>
                {t.swap}
              </Button>
              {trip.via.length < VIA_MAX && (
                <Button variant="ghost" size="sm" icon="plus" onClick={() => change({ via: [...trip.via, null] })}>
                  {t.addVia}
                </Button>
              )}
            </div>
          </div>
          {answered && (
            <div ref={answer}>
              <ChoiceRows
                label={t.ways}
                value={now.own ? 'own' : String(chosen)}
                onChange={setWanted}
                options={routes.map((entry, index) => ({ value: entry.own ? 'own' : String(index), label: titleOf(entry, index), detail: detailOf(entry.route) }))}
              />
              <dl className="realm-surface realm-list-rule mt-3 px-4">
                {[
                  [t.length, milesText(now.route.miles, lang)],
                  [t.time, timeText(now.route.minutes, lang)],
                  [t.withCamps, daysOf(now.route)],
                ].map(([name, value]) => (
                  <div key={name} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
                    <dt className="text-fg-secondary">{name}</dt>
                    <dd className="font-semibold text-fg">{value}</dd>
                  </div>
                ))}
              </dl>
              {hoursADay < 24 && <p className="mt-1.5 text-2xs text-fg-muted">{formatMessage(t.dayHint, { hours: new Intl.NumberFormat(lang).format(hoursADay) })}</p>}
              <p className="sr-only" role="status">
                {`${detailOf(now.route)}, ${daysOf(now.route)}`}
              </p>
              {detour && (
                <div className="mt-3">
                  <p className="text-sm text-fg-secondary">{formatMessage(t.detour, { length: milesText(straight, lang) })}</p>
                  <Button variant="ghost" size="sm" icon="pencil" onClick={drawOwn}>
                    {t.own}
                  </Button>
                </div>
              )}
            </div>
          )}
          {!complete && routes.length === 0 && <p className="text-fg-secondary">{t.start}</p>}
          {same && <p className="text-fg-secondary">{t.same}</p>}
          {complete && !same && !routes.some(({ own }) => !own) && (
            <Alert tone="warning">
              <p>{t.none}</p>
              <p>{t.noneHint}</p>
            </Alert>
          )}
          <div className="space-y-1.5" role="group" aria-labelledby={`${noteId}-means`}>
            <p id={`${noteId}-means`} className="realm-field-label">
              {t.means}
            </p>
            <div className="realm-surface px-4">
              <MapRow icon={flies(means) ? mapIcon('bird') : floats(means) ? mapIcon('waves') : 'footprints'} title={typeof means === 'string' ? t.meansOf[means] : formatMessage(t.homebrew, { name: means.name })} line={meansDetail(means, trip.pace, lang)} onClick={() => setMode({ kind: 'plan', picking: null, page: 'means' })} />
            </div>
            {meansHint && <p className="text-2xs text-fg-muted">{meansHint}</p>}
          </div>
          {hasPace(means) && (
            <div className="space-y-1.5">
              <SegmentedControl label={t.pace} value={trip.pace} onChange={(pace) => change({ pace })} options={PACES.map((pace) => ({ value: pace, label: t.paces[pace] }))} />
              <p className="text-2xs text-fg-muted">{t.paceHint[trip.pace]}</p>
            </div>
          )}
          {!flies(means) && ((water && floats(means)) || terrains.length > 1 || (canEdit && hidden.size > 0)) && (
            <fieldset>
              <legend className="realm-field-label mb-1.5">{t.avoid}</legend>
              <div className="realm-surface flex flex-wrap gap-x-6 gap-y-2 px-4 py-3">
                {water && floats(means) && <Checkbox label={t.avoidWater} checked={trip.avoidWater} onChange={(avoidWater) => change({ avoidWater })} />}
                {terrains.length > 1 && terrains.map((terrain) => <Checkbox key={terrain} label={all.terrains[terrain]} checked={trip.avoid.includes(terrain)} onChange={(on) => change({ avoid: on ? [...trip.avoid, terrain] : trip.avoid.filter((one) => one !== terrain) })} />)}
                {canEdit && hidden.size > 0 && <Checkbox label={t.avoidHidden} checked={trip.avoidHidden} onChange={(avoidHidden) => change({ avoidHidden })} />}
              </div>
            </fieldset>
          )}
          {now && now.route.sections.length > 1 && (
            <section className="space-y-1.5">
              <h3 className="realm-field-label">{t.steps}</h3>
              <ol className="realm-surface realm-list-rule px-4">
                {now.route.sections.map(({ line, kind, terrain, miles, minutes }, index) => {
                  const road = lines.find(({ id }) => id === line);
                  const text = { terrain: terrain ? all.terrains[terrain] : '', length: milesText(miles, lang), time: timeText(minutes, lang) };
                  return (
                    <li key={index}>
                      <MapRow icon={kind && isWaterway(kind) ? mapIcon('waves') : 'footprints'} title={road ? roadName(road, lang) : t.across} line={formatMessage(terrain ? t.stepIn : t.step, text)} />
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
          <div className="space-y-2">
            <Button
              variant="ghost"
              icon="pencil"
              aria-describedby={noteId}
              onClick={drawOwn}
            >
              {trip.own.length > 1 ? t.ownAgain : t.own}
            </Button>
            <p id={noteId} className="text-2xs text-fg-muted">
              {t.ownHint}
            </p>
            {trip.own.length > 1 && !flies(means) && <SelectField label={t.ownTerrain} value={trip.ownTerrain} options={TERRAINS.map((terrain) => ({ value: terrain, label: all.terrains[terrain] }))} onChange={(ownTerrain) => change({ ownTerrain })} />}
          </div>
        </>
      )}
    </MapPanel>
  );
}
