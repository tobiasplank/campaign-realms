/**
 * The fog tools of a DM over the whole page (plan 20261225_plan_map_fog.md,
 * step 4): choosing a party, uncovering and covering, and the map as its
 * players see it. Loaded only when somebody opens it; works on phones, too.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import ActionMenu from '../../base/ActionMenu';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon, { type IconName } from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import { usePartyData } from '../../campaign/workspace/usePartyData';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFog';
import { mapIcon } from '../../../lib/icons/maps';
import { characterNames } from '../../../lib/campaign/characterCards';
import { partiesOf } from '../../../lib/campaign/parties';
import { playersUnread } from '../../../lib/campaign/playersUnread';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import { formatLength } from '../../../lib/maps/drawing/measures';
import { FogRequestError } from '../../../lib/maps/fog/client';
import { beginShape, brushScale, drawnOn, FOG_TOOLS, isShape, shapeAt, type FogTool } from '../../../lib/maps/fog/hand';
import { shownCells, withShape, type FogShape } from '../../../lib/maps/fog/mask';
import { FogFullError } from '../../../lib/maps/fog/seal';
import type { FoggedMap } from '../../../lib/maps/fog/store';
import { openViews, seenMaps, type SeenMap } from '../../../lib/maps/fog/views';
import type { Point } from '../../../lib/maps/grid';
import type { FogStroke } from '../../../lib/maps/view/fogPaint';
import { NO_ROADS } from '../../../lib/maps/network/roads';
import { MapUploadError } from '../../../lib/maps/upload';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { WorldGraph } from '../../../lib/world';
import styles from '../../../styles/map-fog.late.css?url';
import { later } from '../../base/Later';
import Slider from '../draw/Slider';
import MapPage from '../MapPage';
import MapView, { type ShownPlace } from '../MapView';
import type { MapItem } from '../MapsApp';
import type { MapAccess } from '../OpenMapPage';
import type { MapControls, MapTool } from '../useCamera';
import FigureLayer from '../figures/FigureLayer';
import { useFigures, type FiguresInHand } from '../figures/useFigures';
import { useRoomyItem } from '../figures/useRoomyItem';
import { useWide } from '../../../lib/ui/useWide';
import { useFog, type FogInHand } from './useFog';

/** By address (src/lib/ui/lateStyles.ts) */
export { styles };

const FogDialog = later(() => import('./FogDialog'));
const LiftDialog = later(() => import('./LiftDialog'));

const ICONS: Record<FogTool, IconName> = { brush: mapIcon('brush'), box: 'square', round: 'circle', area: mapIcon('freehand') };
/** Choice for all of them at once */
const ALL = 'all';
/** More of them stand in a list that opens */
const CARDS_MAX = 5;

interface FogPageProps {
  userId: string;
  publicId: string;
  lang: Locale;
  access: MapAccess;
  item: MapItem;
  open: FoggedMap;
  records: readonly CampaignCharacterRecord[];
  graph: WorldGraph | null;
  places: readonly ShownPlace[];
  reload: () => Promise<void>;
  onClose: () => void;
}

interface Group {
  /** `p:<party>` or `c:<character>` */
  key: string;
  name: string;
}

export interface FogGroups {
  parties: Group[];
  characters: Group[];
  /** Offered one by one: parties of player characters, and characters without one */
  choice: Group[];
  /** There, but their names can't be read: never offered, but "all" means them too */
  unnamed: string[];
  /** Those of them no party of player characters stands for */
  alone: string[];
  /** The characters could not be loaded: "all" would leave some out without a word */
  missing: boolean;
}

function useGroups({ access, records, lang }: Pick<FogPageProps, 'access' | 'records' | 'lang'>): FogGroups | null {
  const { parties, memberships, ready, nameOf } = usePartyData(access.campaignId, access.identity, lang);
  const [names, setNames] = useState<ReadonlyMap<string, string> | 'failed' | null>(null);
  useEffect(() => {
    let active = true;
    characterNames(access.campaignId, records, access.identity)
      .then((found) => active && setNames(found))
      .catch((err: unknown) => {
        console.error('[maps] Loading the names of the characters failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setNames('failed');
      });
    return () => {
      active = false;
    };
  }, [access.campaignId, access.identity, records]);
  return useMemo(() => {
    if (!ready || !names) return null;
    const known = names === 'failed' ? new Map<string, string>() : names;
    const sorted = (groups: Group[]) => groups.sort((a, b) => compareLabels(a.name, b.name, lang));
    const all = { parties: sorted(parties.map((party) => ({ key: `p:${party.id}`, name: nameOf(party.name) }))), characters: sorted([...known].map(([id, name]) => ({ key: `c:${id}`, name }))) };
    const played = new Set(parties.filter(({ cast }) => cast === 'pc').map(({ id }) => `p:${id}`));
    const alone = (key: string) => partiesOf(key.slice(2), memberships, true).every((party) => !played.has(`p:${party}`));
    const nameless = records.filter(({ id }) => !known.has(id)).map(({ id }) => `c:${id}`);
    const opened = new Set(parties.map(({ id }) => id));
    return {
      ...all,
      unnamed: [...new Set(memberships.map(({ partyId }) => partyId).filter((id) => !opened.has(id)))].map((id) => `p:${id}`).concat(nameless),
      alone: nameless.filter(alone),
      missing: names === 'failed' || (records.length === 0 && playersUnread() !== null),
      choice: [...all.parties.filter(({ key }) => played.has(key)), ...all.characters.filter(({ key }) => alone(key))],
    };
  }, [ready, names, records, parties, memberships, nameOf, lang]);
}

export default function FogPage(props: FogPageProps) {
  const { lang, access, open, onClose } = props;
  const t = getTranslations(lang).mapFog.page;
  const groups = useGroups(props);
  const hand = useFog(access, open);
  const waiting = useDelayedFlag(hand === null || !groups);
  if (hand && hand !== 'failed' && groups) return <Fog {...props} hand={hand} groups={groups} />;
  return (
    <MapPage
      back={{ label: t.back, run: onClose }}
      title={formatMessage(t.title, { title: props.item.title })}
      line={
        waiting && hand !== 'failed' ? (
          <span className="flex items-center gap-2" role="status">
            <Icon name="loader" className="animate-spin" />
            {t.loading}
          </span>
        ) : undefined
      }
    >
      <div className="realm-map">
        {hand === 'failed' && (
          <div className="realm-map__notes">
            <Alert tone="danger">{t.loadFailed}</Alert>
          </div>
        )}
      </div>
    </MapPage>
  );
}

function problemText(problem: unknown, pending: boolean, t: ReturnType<typeof getTranslations>['mapFog']['page']): string {
  // Every stroke is stored: what was covered is covered, only pictures of uncovered parts are missing
  if (!pending) return problem instanceof MapUploadError && problem.problem === 'full' ? t.moreCovered : t.notAll;
  if (problem instanceof FogFullError) return t.full;
  if (problem instanceof MapUploadError && problem.problem === 'full') return t.noRoom;
  if (problem instanceof FogRequestError && problem.status === 400) return t.gone;
  return t.failed;
}

const NOBODY: ReadonlySet<string> = new Set();

/** The page with everything loaded (exported for its test) */
export function Fog({ userId, publicId, lang, access, item, open, graph, places, reload, onClose, hand, groups }: FogPageProps & { hand: FogInHand; groups: FogGroups }) {
  const t = getTranslations(lang).mapFog;
  const { keeper, locked, version } = hand;
  const { payload } = open.map;
  const { picture } = payload;
  const { look } = payload.fog;
  const root = useRef<HTMLDivElement>(null);
  /** Groups that have a fog already stay in the choice, also when a character joined a party */
  const choice = useMemo(() => {
    const known = [...groups.parties, ...groups.characters];
    const more = keeper.fogs().flatMap(({ group }) => (groups.choice.some(({ key }) => key === group) ? [] : known.filter(({ key }) => key === group)));
    return [...groups.choice, ...more].filter(({ key }) => !locked.includes(key));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keeper stays the same object, `version` tells of changes
  }, [groups, keeper, locked, version]);
  /** Whom "all" means: also groups with a fog whose names can't be read */
  const everyone = useMemo(() => {
    const nameless = keeper.fogs().flatMap(({ group }) => (groups.unnamed.includes(group) && !locked.includes(group) ? [group] : []));
    return [...choice.map(({ key }) => key), ...nameless];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keeper stays the same object, `version` tells of changes
  }, [choice, groups, keeper, locked, version]);
  /** Without a fog of their own they still see nothing of the map */
  const leftOut = groups.alone.filter((key) => !everyone.includes(key) && !locked.includes(key)).length;
  const usable = everyone.length > 0 && !groups.missing;
  const [picked, setPicked] = useState<string | null>(null);
  const target = picked !== null && (picked === ALL || choice.some(({ key }) => key === picked)) ? picked : everyone.length === 1 && choice.length === 1 ? choice[0].key : ALL;
  const chosen = useMemo(() => (target === ALL ? everyone : [target]), [target, everyone]);
  const [uncover, setUncover] = useState(true);
  const [tool, setTool] = useState<FogTool>('brush');
  const { grid, cell } = payload;
  const gridSize = grid && cell ? grid.size : null;
  const scale = useMemo(() => brushScale({ width: picture.width, height: picture.height }, gridSize), [picture.width, picture.height, gridSize]);
  const [width, setWidth] = useState(scale.first);
  const radius = (width * scale.pixels) / 2;
  const [tools, setTools] = useState(true);
  const [asPlayers, setAsPlayers] = useState(false);
  /** Whose view shows while the tools mean all of them */
  const [viewer, setViewer] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'settings' | 'lift' | null>(null);
  const state = keeper.state();
  const saving = useDelayedFlag(state === 'saving');

  const fog = useMemo(() => {
    const masks = chosen.map((group) => keeper.wanted(group));
    const [first, ...others] = masks.map(shownCells);
    const { columns, rows } = masks[0] ?? { columns: 1, rows: 1 };
    return { cells: { columns, rows, open: first ? first.map((value, index) => (value && others.every((mask) => mask[index]) ? 1 : 0)) : new Uint8Array(1) }, look };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keeper stays the same object, `version` tells of changes
  }, [keeper, version, chosen, look]);

  const stroke = useRef<FogStroke | null>(null);
  const redraw = useRef(() => {});
  const middle = useRef<() => Point | null>(() => null);
  const mapTool = useRef<MapTool | null>(null);
  const [done, setDone] = useState(0);
  const change = (shape: FogShape, way = uncover) => {
    keeper.stroke(chosen, (mask) => withShape(mask, shape, way));
    setDone((count) => count + 1);
  };
  // The finished stroke stays until the fog under it has changed; the view's own effect ran before this one
  useEffect(() => {
    if (stroke.current) stroke.current = { ...stroke.current, shape: null };
    redraw.current();
  }, [done]);
  const brush = (at: Point | null) => (tool === 'brush' && at ? { at, radius } : null);
  const show = (shape: FogShape | null, at: Point | null) => {
    stroke.current = shape || at ? { shape, uncover, brush: brush(at) } : null;
    redraw.current();
  };
  mapTool.current = {
    down: (point) => {
      if (!usable) return false;
      show(beginShape(tool, point, radius), point);
      return true;
    },
    move: (points) => {
      if (stroke.current?.shape) show(drawnOn(stroke.current.shape, points), points[points.length - 1] ?? null);
    },
    up: () => {
      const shape = stroke.current?.shape;
      if (shape && isShape(shape)) change(shape);
      else show(null, null);
    },
    cancel: () => show(null, null),
    hover: (point) => {
      if (!stroke.current?.shape) show(null, point);
    },
    key: (event) => {
      if (event.key !== 'Enter' || !usable) return false;
      const at = middle.current();
      if (at) change(shapeAt(tool, at, radius));
      return true;
    },
  };

  const undo = useRef(() => {});
  undo.current = () => {
    if (groups.missing || !keeper.canUndo()) return;
    keeper.undo();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 'z' || event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      undo.current();
    };
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);
  useEffect(() => root.current?.querySelector<HTMLElement>('[data-map-back]')?.focus({ preventScroll: true }), []);
  const unsaved = state === 'saving' || keeper.pending();
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  // The stored view, opened as its players open it
  const [seen, setSeen] = useState<SeenMap | 'nothing' | null>(null);
  const viewed = !asPlayers ? null : target !== ALL ? target : (choice.find(({ key }) => key === viewer) ?? choice[0])?.key ?? null;
  const settled = state === 'saving' ? null : version;
  useEffect(() => {
    if (viewed === null) return setSeen(null);
    // A running save tells when it is done
    if (settled === null) return;
    let active = true;
    const stored = keeper.fogs().find(({ group }) => group === viewed);
    void (stored ? openViews(access.campaignId, [{ id: stored.view, ...stored.head.payload }]) : Promise.resolve({ views: [] }))
      .then(({ views }) => active && setSeen(seenMaps(views)[0] ?? 'nothing'))
      .catch((err: unknown) => {
        console.error('[maps] Opening what players see failed:', err instanceof Error ? err.name : 'unknown');
      });
    return () => {
      active = false;
    };
  }, [viewed, settled, keeper, access.campaignId]);
  // Figures only show here: all of them over the fog, and in the players' view those its group gets
  const figures = useFigures({ lang, access, item, userId, publicId, isDm: true, grid, needed: false });
  const { item: seenItem, onSpots } = useRoomyItem(
    useMemo((): MapItem => (seen === null || seen === 'nothing' ? { ...item, open: null, views: null } : { ...item, ...seen, marks: { ...item.marks, places: seen.places, roads: NO_ROADS }, open: null }), [seen, item]),
  );
  const theirs = useFigures({ lang, access, item: seenItem, userId, publicId, isDm: false, grid: seenItem.grid, needed: false, onSpots });
  const seenPlaces = useMemo(
    () =>
      seenItem.marks.places.flatMap(({ id, x, y, nodeId }): ShownPlace[] => {
        const node = graph?.byId.get(nodeId);
        return node ? [{ id, x, y, name: node.payload.title }] : [];
      }),
    [seenItem, graph],
  );
  const still = (from: FiguresInHand, on: MapItem) => (controls: MapControls) => <FigureLayer lang={lang} tokens={from.tokens} size={on.scene.size} grid={on.grid} sized={on.grid} cell={on.cell} bare={from.bare} controls={controls} open={null} chosen={NOBODY} choosing={false} />;
  const nameOf = (key: string) => [...groups.parties, ...groups.characters].find((group) => group.key === key)?.name ?? t.page.unnamed;
  const looking = viewed !== null;
  const percent = new Intl.NumberFormat(lang, { style: 'percent' });
  const sizeText = (value: number) => (scale.by === 'cells' && cell ? formatLength(value, cell, lang) : formatMessage(t.tools.percent, { percent: percent.format(value) }));

  const wide = useWide();
  const everyoneText = everyone.every((key) => key.startsWith('p:')) ? t.tools.everyone : t.tools.everybody;
  const targets = [...choice.map(({ key, name }) => ({ value: key, label: name })), ...(!looking && (everyone.length > 1 || choice.length === 0) ? [{ value: ALL, label: everyoneText }] : [])];
  // Looking at one group doesn't change whom the tools mean when they mean all
  const pick = looking && target === ALL ? setViewer : setPicked;
  const undoing = { disabled: groups.missing || !keeper.canUndo(), onClick: () => undo.current() };
  const settings = { id: 'settings', label: t.page.settings, icon: 'type' as const, disabled: groups.missing, onSelect: () => setDialog('settings') };
  const lift = { id: 'lift', label: t.page.lift, icon: 'eye' as const, tone: 'danger' as const, disabled: groups.missing || state === 'saving', onSelect: () => setDialog('lift') };
  const ready = !looking && usable;
  const players = choice.length > 0 && (
    <Button variant={wide ? 'primary' : 'ghost'} icon={looking ? undefined : 'eye'} fullWidth={wide} onClick={() => setAsPlayers(!asPlayers)}>
      {looking ? t.tools.asDm : t.tools.asPlayers}
    </Button>
  );
  const side = (
    <section className="realm-map-sheet realm-fog" aria-label={t.page.panel}>
      {everyone.length > 0 &&
        (wide && targets.length <= CARDS_MAX ? (
          <div className="space-y-2">
            <h3 className="font-serif text-xl font-medium text-heading">{t.tools.for}</h3>
            <div role="radiogroup" aria-label={t.tools.for} className="realm-surface realm-list-rule px-4">
              {targets.map(({ value, label }) => (
                <label key={value} className="realm-map-choice">
                  <input type="radio" name="fog-group" className="sr-only" checked={(viewed ?? target) === value} onChange={() => pick(value)} />
                  <span className="realm-map-choice__circle" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-serif text-lg font-semibold text-heading wrap-anywhere">{label}</span>
                    {value === ALL && <span className="block text-xs text-fg-secondary">{t.tools.several}</span>}
                  </span>
                </label>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <SelectField className="min-w-0 flex-1" label={t.tools.for} value={viewed ?? target} onChange={pick} options={targets} />
            {!wide && (
              <Button variant="ghost" aria-expanded={tools} aria-label={tools ? t.page.closePanel : t.page.openPanel} title={tools ? t.page.closePanel : t.page.openPanel} onClick={() => setTools(!tools)}>
                <Icon name={tools ? 'chevron-down' : 'chevron-up'} />
              </Button>
            )}
          </div>
        ))}
      {groups.missing && <Alert tone="warning">{t.page.playersMissing}</Alert>}
      {everyone.length === 0 && !groups.missing && <Alert tone="info">{t.page.nobody}</Alert>}
      {(tools || wide) && ready && (
        <>
          <SegmentedControl
            label={t.tools.what}
            value={uncover ? 'uncover' : 'cover'}
            onChange={(next) => setUncover(next === 'uncover')}
            options={[
              { value: 'uncover', label: t.tools.uncover },
              { value: 'cover', label: t.tools.cover },
            ]}
          />
          <div className="realm-fog__tools" role="group" aria-label={t.tools.how}>
            {FOG_TOOLS.map((name) => (
              <button key={name} type="button" className={tool === name ? 'realm-fog-tool realm-chosen' : 'realm-fog-tool'} aria-pressed={tool === name} onClick={() => setTool(name)}>
                <Icon name={ICONS[name]} />
                {t.tools[name]}
              </button>
            ))}
          </div>
          {tool === 'brush' && <Slider label={t.tools.size} steps={scale.steps} value={width} text={sizeText} onChange={setWidth} />}
          {wide && (
            <>
              <div className="flex flex-wrap justify-between gap-x-4">
                <Button variant="ghost" icon="eye" onClick={() => change({ kind: 'all' }, true)}>
                  {t.tools.uncoverAll}
                </Button>
                <Button variant="ghost" icon="eye-off" onClick={() => change({ kind: 'all' }, false)}>
                  {t.tools.coverAll}
                </Button>
              </div>
              <p className="text-sm text-fg-secondary">{t.tools.coverHint}</p>
            </>
          )}
          {target === ALL && leftOut > 0 && <p className="text-sm text-warning">{leftOut === 1 ? t.page.leftOutOne : formatMessage(t.page.leftOut, { count: leftOut })}</p>}
        </>
      )}
      {wide ? (
        players
      ) : (
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" aria-label={t.page.undo} title={t.page.undo} {...undoing}>
            <Icon name="undo" />
          </Button>
          {players}
          <ActionMenu
            label={t.page.menu}
            items={[
              ...(ready
                ? [
                    { id: 'uncover', label: t.tools.uncoverAll, icon: 'eye' as const, onSelect: () => change({ kind: 'all' }, true) },
                    { id: 'cover', label: t.tools.coverAll, icon: 'eye-off' as const, onSelect: () => change({ kind: 'all' }, false) },
                  ]
                : []),
              settings,
              lift,
            ]}
          />
        </div>
      )}
    </section>
  );

  const notes = (state === 'failed' || locked.length > 0 || (looking && seen === 'nothing')) && (
    <div className="realm-map__notes">
      {looking && seen === 'nothing' && <Alert tone="info">{formatMessage(t.tools.nothingYet, { name: nameOf(viewed) })}</Alert>}
      {locked.length > 0 && <Alert tone="warning">{formatMessage(t.page.locked, { name: new Intl.ListFormat(lang, { type: 'conjunction' }).format(locked.map(nameOf)) })}</Alert>}
      {state === 'failed' && (
        <Alert tone={unsaved ? 'danger' : 'warning'}>
          <p>{problemText(keeper.problem(), keeper.pending(), t.page)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="ghost" onClick={keeper.retry}>
              {t.page.retry}
            </Button>
            <Button variant="ghost" onClick={keeper.discard}>
              {unsaved ? t.page.discard : t.page.hide}
            </Button>
          </div>
        </Alert>
      )}
    </div>
  );
  return (
    <MapPage
      ref={root}
      back={{ label: t.page.back, run: onClose }}
      title={looking && seen !== null && seen !== 'nothing' ? seen.title : formatMessage(t.page.title, { title: item.title })}
      line={<span role="status">{state === 'failed' && unsaved ? t.page.notSaved : saving ? t.page.saving : unsaved ? '' : t.page.saved}</span>}
      tools={
        wide && (
          <>
            <Button variant="ghost" icon="undo" {...undoing}>
              {t.page.undo}
            </Button>
            <Button variant="ghost" icon={settings.icon} disabled={settings.disabled} onClick={settings.onSelect}>
              {settings.label}
            </Button>
            <Button variant="danger" disabled={lift.disabled} onClick={lift.onSelect}>
              {lift.label}
            </Button>
          </>
        )
      }
      side={side}
    >
      {(() => {
        if (looking && seen !== null && seen !== 'nothing') {
          return (
            <MapView key="seen" lang={lang} title={seen.title} scene={seenItem.scene} north={seen.north} grid={seenItem.grid?.shown ? seenItem.grid : null} places={seenPlaces} openPlace={null} onPlace={() => undefined} onMap={still(theirs, seenItem)}>
              {notes}
            </MapView>
          );
        }
        return (
          <MapView key="fog" lang={lang} title={item.title} scene={item.scene} fog={{ fog, tool: mapTool, stroke, redraw, middle }} north={payload.north} grid={grid} places={places} openPlace={null} onPlace={() => undefined} onMap={still(figures, item)} keysText={t.page.keys}>
            {notes}
          </MapView>
        );
      })()}
      {dialog === 'settings' && (
        <FogDialog
          lang={lang}
          access={access}
          open={open}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await reload();
            setDialog(null);
          }}
        />
      )}
      {dialog === 'lift' && (
        <LiftDialog
          lang={lang}
          access={access}
          open={open}
          options={{ parties: groups.parties.map(({ key, name }) => ({ id: key.slice(2), name })), characters: groups.characters.map(({ key, name }) => ({ id: key.slice(2), name })) }}
          onClose={() => setDialog(null)}
          onLifted={async () => {
            await reload();
            onClose();
          }}
        />
      )}
    </MapPage>
  );
}
