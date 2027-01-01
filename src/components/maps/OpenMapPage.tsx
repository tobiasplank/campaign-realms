/**
 * One open map over the whole page (plan 09, building plan 4 to 7; redesign,
 * stage 8): the way back through the maps, its tools, and in the column beside
 * it a place, a figure or what a tool shows. DM roles put places on it and
 * choose who sees it. A hidden place goes into the part
 * players never get, `saveMarks` decides that.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { later } from '../base/Later';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/maps';
import '../../i18n/parts/mapFigures';
import { mapIcon } from '../../lib/icons/maps';
import { fightPath } from '../../lib/campaign/invites';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError, requestContentOutline } from '../../lib/campaignContent/client';
import type { Identity } from '../../lib/crypto/identity';
import { mayUse } from '../../lib/crypto/formerMembers';
import { audienceOf } from '../../lib/maps/audience';
import { formatLength } from '../../lib/maps/drawing/measures';
import { isFogged } from '../../lib/maps/fog/store';
import type { Point } from '../../lib/maps/grid';
import { takeFight } from '../../lib/maps/figures/lineup';
import { MAP_LIMITS } from '../../lib/maps/map';
import type { MapMarks } from '../../lib/maps/marks';
import { moveEnds, onTenth } from '../../lib/maps/network/roads';
import { together } from '../../lib/maps/view/roadLines';
import { knownFrom, mapRows, MapMarksError, saveMarks, type MapSettings } from '../../lib/maps/marksStore';
import { mapOfPlace, mapsAbove, withoutPlace, withPlace } from '../../lib/maps/overview';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { WorldGraph } from '../../lib/world';
import styles from '../../styles/maps.late.css?url';
import type { MapItem, MapsAppProps } from './MapsApp';
import MapPage, { MapToolButton } from './MapPage';
import MapView, { type ShownPlace } from './MapView';
import MeasureBar, { measured } from './MeasureBar';
import type { PlaceSources } from './placeSources';
import PlaceWindow from './PlaceWindow';
import FigureLayer, { type FigureMove } from './figures/FigureLayer';
import type { Placing } from './figures/FigurePanel';
import FiguresNote from './figures/FiguresNote';
import { useLineup } from './figures/useLineup';
import { useFigures } from './figures/useFigures';
import { useRoomyItem } from './figures/useRoomyItem';
import GridFrame from './GridFrame';
import { useGridSettings } from './useGridSettings';
import { drawWay, useMeasure } from './useMeasure';
import { useRoads } from './roads/useRoads';
import { useWide } from '../../lib/ui/useWide';
import FormerNote from '../campaign/former/FormerNote';

/** By address, so that the overview starts without them; `later` loads them before the map shows */
export { styles };

const FigureChosen = later(() => import('./figures/FigureChosen'));
const FigurePanel = later(() => import('./figures/FigurePanel'));
const FightBar = later(() => import('./figures/FightBar'));
const FigureWindow = later(() => import('./figures/FigureWindow'));
const GridPanel = later(() => import('./GridPanel'));
const EditMapDialog = later(() => import('./EditMapDialog'));
const FogDialog = later(() => import('./fog/FogDialog'));
const FogPage = later(() => import('./fog/FogPage'), { spinner: true });
const MapAudienceDialog = later(() => import('./MapAudienceDialog'));
const PlacesPanel = later(() => import('./PlacesPanel'));
const PutPlaceDialog = later(() => import('./PutPlaceDialog'));
const RoadBar = later(() => import('./roads/RoadBar'));
const RoadLayer = later(() => import('./roads/RoadLayer'));
const RoadsSide = later(() => import('./roads/RoadsSide'));
const ThisMapPanel = later(() => import('./ThisMapPanel'));

/** What every write of the page needs */
export interface MapAccess {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
}

interface OpenMapPageProps extends MapsAppProps {
  access: MapAccess;
  item: MapItem;
  items: readonly MapItem[];
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  reload: () => Promise<void>;
  onOpen: (id: string | null) => void;
  /** Uploads the map of a place */
  onAdd: (placeId: string) => void;
  /** The drawing the map was made from, for DM roles */
  drawing: { open: () => void; remove: (() => Promise<void>) | undefined } | null;
  /** Waits until it is certain whether there is one; false: that can't be told now */
  knowsDrawing: () => Promise<boolean>;
}

/** The reader moved a figure since the page was loaded: the hint has done its work */
let movedOnce = false;
const LIVE_TABLES = ['campaign_content'] as const;
type Dialog = 'edit' | 'audience' | 'fog' | 'place';
/** What the column beside the map shows while no place or figure is open */
type Panel = 'places' | 'roads' | 'figures' | 'map';

export default function OpenMapPage({ access, item: asStored, items, graph, reloadGraph, reload, onOpen, onAdd, drawing, knowsDrawing, isDm, userId, publicId, lang, records, codex, quests, shops }: OpenMapPageProps) {
  const { maps: t, mapFigures: figureTexts } = getTranslations(lang);
  const { item, onSpots } = useRoomyItem(asStored);
  const root = useRef<HTMLDivElement>(null);
  const wide = useWide();
  /** World node whose window is open: marks change their id when they are shown */
  const [openNode, setOpenNode] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [saving, setSaving] = useState(false);
  const [sources, setSources] = useState<PlaceSources | null>(null);

  /** The tools for its fog lie over the page */
  const [inFog, setInFog] = useState(false);
  /** The map's row, which players of a map with fog don't have */
  const { open } = item;
  const fogged = isDm && open && isFogged(open) ? open : null;
  const toolsOpen = inFog && fogged !== null;

  useEffect(() => root.current?.querySelector<HTMLElement>('[data-map-back]')?.focus({ preventScroll: true }), [toolsOpen]);

  const { campaignId, keys, identity } = access;
  const loadSources = useCallback(
    () =>
      void import('./placeSources')
        .then(({ loadPlaceSources }) => loadPlaceSources(campaignId, keys, identity, { codex, quests, shops }))
        .then(setSources)
        .catch((err: unknown) => console.error('[maps] Loading what places show failed:', err instanceof Error ? err.name : 'unknown')),
    [campaignId, keys, identity, codex, quests, shops],
  );
  // Only maps with places need them; later changes are followed
  const needed = item.marks.places.length > 0;
  useEffect(() => {
    if (needed) loadSources();
  }, [needed, loadSources]);
  useRealtime(campaignId, LIVE_TABLES, loadSources, { enabled: needed, throttleMs: 3000 });

  // A place the reader can't open has no name here, so it isn't shown
  const places = useMemo(
    () =>
      item.marks.places.flatMap(({ id, x, y, nodeId }): (ShownPlace & { nodeId: string })[] => {
        const node = graph?.byId.get(nodeId);
        return node ? [{ id, x, y, nodeId, name: node.payload.title, hidden: isDm && node.visibility !== 'party' }] : [];
      }),
    [item.marks, graph, isDm],
  );
  const shownNode = openNode === null ? undefined : graph?.byId.get(openNode);
  const openMark = places.find((place) => place.nodeId === openNode)?.id ?? null;
  const [facts, setFacts] = useState<import('./placeSources').PlaceFacts | null>(null);
  useEffect(() => {
    if (!sources || !graph || openNode === null) return setFacts(null);
    let active = true;
    void import('./placeSources').then(({ factsOf }) => active && setFacts(factsOf(sources, graph, openNode)));
    return () => {
      active = false;
    };
  }, [sources, graph, openNode]);

  const closeWindow = () => {
    const mark = openMark;
    setOpenNode(null);
    if (mark) root.current?.querySelector<HTMLElement>(`[data-mark="${CSS.escape(mark)}"]`)?.focus({ preventScroll: true });
  };

  /** Stores changed marks; the known places are asked anew, so a place hidden meanwhile stays hidden */
  const change = async (marks: MapMarks, done: string, settings?: Partial<MapSettings>): Promise<boolean> => {
    if (!open) return false;
    setSaving(true);
    try {
      await saveMarks(campaignId, open, marks, knownFrom(await requestContentOutline(campaignId)), keys, identity, settings);
      await reload();
      showToast(done, 'success');
      return true;
    } catch (err) {
      console.error('[maps] Storing the places of a map failed:', err instanceof Error ? err.name : 'unknown');
      const conflict = err instanceof ContentRequestError && err.status === 409;
      if (conflict) await reload();
      showToast(err instanceof MapMarksError ? (err.problem === 'locked' ? t.open.marksLocked : formatMessage(t.open.tooMany, { max: MAP_LIMITS.places })) : conflict ? t.open.conflict : t.open.changeFailed, conflict || err instanceof MapMarksError ? 'warning' : 'danger');
      return false;
    } finally {
      setSaving(false);
    }
  };
  const nameOf = (nodeId: string) => graph?.byId.get(nodeId)?.payload.title ?? '';
  const put = (point: Point) => {
    if (placing === null || saving) return;
    const nodeId = placing;
    setPlacing(null);
    const before = item.marks.places.find((place) => place.nodeId === nodeId);
    const next = withPlace(item.marks, nodeId, point, () => crypto.randomUUID());
    if (before) {
      // Roads that end there go along. An open one stays when players don't know the place: its end would tell them where it went.
      const isOpen = graph?.byId.get(nodeId)?.visibility === 'party';
      const { roads: network } = next;
      const moved = moveEnds(network.lines, before, onTenth(point));
      next.roads = { ...network, lines: network.lines.map((line, index) => (isOpen || network.hidden.has(line.id) ? moved[index] : line)) };
    }
    void change(next, formatMessage(t.place.stored, { name: nameOf(nodeId) }));
  };

  const gridding = useGridSettings(item.scene.size);
  const [zoom, setZoom] = useState(100);
  const { grid, cell } = gridding.open ? gridding : item;
  // Players see lines only when a DM shows them; a way along them would tell them otherwise
  const seesGrid = grid !== null && (isDm || grid.shown);
  const measure = useMeasure(grid, seesGrid);
  const roads = useRoads({
    marks: item.marks,
    places,
    save: isDm && open ? (next, done) => change({ ...item.marks, roads: next }, done) : undefined,
    saving,
    onFull: () => showToast(t.open.roadsFull, 'warning'),
    messages: { stored: t.open.roadStored },
  });
  const last = measure.points.at(-1);
  const known = gridding.tool?.kind === 'known' ? gridding.tool : null;
  const knownWay = useMemo(() => known && drawWay([known.from, known.to]), [known]);
  const over = useMemo(() => together(item.marks.roads.off ? null : roads.over, measure.over ?? knownWay), [item.marks.roads.off, roads.over, measure.over, knownWay]);
  const newest = useRef(item);
  newest.current = item;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [names, setNames] = useState(true);
  const [placingFigures, setPlacingFigures] = useState<Placing | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [openFigure, setOpenFigure] = useState<string | null>(null);
  /** The page of the fight sent a DM role here to put it on this map */
  const [fightToPlace, setFightToPlace] = useState(() => (isDm ? takeFight(item.id) : null));
  const figures = useFigures({ lang, access, item, userId, publicId, isDm, grid: seesGrid ? grid : null, needed: panel === 'figures' || fightToPlace !== null, fighting: fightToPlace !== null, onSpots });
  const [moved, setMoved] = useState(movedOnce);
  const onMove = (moves: FigureMove[]) => {
    movedOnce = true;
    setMoved(true);
    figures.move(moves);
  };
  const lineup = useLineup(lang, access, fightToPlace, figures, () => setFightToPlace(null));
  const placingNow = placingFigures ?? lineup.placing;
  const shownFigure = openFigure === null ? undefined : figures.tokens.find(({ key }) => key === openFigure);
  const showFigure = (key: string) => {
    setOpenNode(null);
    setOpenFigure(key);
    // On phones the panel would cover both
    if (!wide) setPanel(null);
  };
  const closeFigure = () => {
    const key = openFigure;
    setOpenFigure(null);
    if (key) root.current?.querySelector<HTMLElement>(`[data-figure="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  };
  const stopChoosing = () => {
    setChoosing(false);
    figures.chooseNone();
  };
  /** Only one thing at a time takes the clicks on the map */
  const clear = () => {
    setOpenNode(null);
    setOpenFigure(null);
    setPlacing(null);
    setPlacingFigures(null);
    setFightToPlace(null);
    setPanel(null);
    roads.close();
    stopChoosing();
  };
  const closePanel = () => {
    const name = panel;
    setPanel(null);
    roads.close();
    setPlacingFigures(null);
    const page = root.current;
    // In a fight on a phone the tools stand in the menu
    const from = [page?.querySelector<HTMLElement>(`[data-map-tool="${name}"]`), page?.querySelector<HTMLElement>('.realm-map-head__menu button')].find((button) => button?.checkVisibility());
    from?.focus({ preventScroll: true });
  };
  const toggle = (name: Panel) => {
    if (panel === name && openNode === null && openFigure === null) return closePanel();
    clear();
    measure.stop();
    gridding.close();
    setPanel(name);
    if (name === 'roads') roads.open();
  };
  const putFigures = (point: Point) => {
    if (placingNow && figures.place(placingNow, point)) setPlacingFigures(null);
  };
  const openGrid = async () => {
    // Taken for an uploaded picture, a drawn map would offer what only its drawing decides
    if (!(await knowsDrawing())) return showToast(t.grid.openFailed, 'danger');
    clear();
    measure.stop();
    // Another DM may have changed the grid while this waited
    gridding.begin(newest.current);
  };
  const saveGrid = async () => {
    // A grid that wasn't stored stays open, so that nothing set by hand is lost
    if (await change(item.marks, t.grid.saved, { grid: gridding.grid, cell: gridding.grid && gridding.cell })) gridding.close();
  };

  const above = mapsAbove(items, item.id);
  const parent = above.at(-1);
  const shownTo = isDm && open && !fogged ? audienceOf(open).shownTo : null;
  const whole = open && { ...item, open };
  const placeMap = openNode === null ? null : mapOfPlace(items.filter((map) => map.id !== item.id), openNode);
  const scale = grid && cell && seesGrid ? formatMessage(t.open.scale, { length: formatLength(1, cell, lang) }) : undefined;
  const backTo = formatMessage(t.open.back, { title: parent?.title ?? t.open.all });
  const taken = measure.active || placing !== null || placingNow !== null || lineup.waiting || choosing || roads.busy;
  if (fogged && inFog) return <FogPage userId={userId} publicId={publicId} lang={lang} access={access} item={item} open={fogged} records={records} graph={graph} places={places} reload={reload} onClose={() => setInFog(false)} />;
  const side = shownFigure ? (
    <FigureWindow
      lang={lang}
      token={shownFigure}
      dm={
        isDm
          ? {
              onSize: (size) => figures.resize(shownFigure, size),
              onKeep: (keep) => figures.keep([shownFigure.key], keep),
              onDrop: () => {
                setOpenFigure(null);
                figures.drop([shownFigure.key]);
              },
            }
          : undefined
      }
      onClose={closeFigure}
    />
  ) : shownNode && graph ? (
    <PlaceWindow
      lang={lang}
      publicId={publicId}
      node={shownNode}
      graph={graph}
      facts={facts}
      map={placeMap && { title: placeMap.title, hidden: isDm && placeMap.open !== null && !isFogged(placeMap.open) && audienceOf(placeMap.open).shownTo === 'gm', open: () => onOpen(placeMap.id) }}
      hasMap={item.marks.places.some((place) => place.nodeId === shownNode.id && place.ownMap)}
      onClose={closeWindow}
      dm={
        isDm
          ? {
              busy: saving,
              onAddMap: () => onAdd(shownNode.id),
              onMove: () => (setOpenNode(null), setPlacing(shownNode.id)),
              onRemove: () => {
                setOpenNode(null);
                void change(withoutPlace(item.marks, shownNode.id), formatMessage(t.place.removed, { name: shownNode.payload.title }));
              },
            }
          : undefined
      }
    />
  ) : gridding.open ? (
    <GridPanel lang={lang} drawn={drawing !== null} fogged={fogged !== null} zoom={zoom} settings={gridding} busy={saving} onSave={() => void saveGrid()} onClose={gridding.close} />
  ) : panel === 'places' ? (
    <PlacesPanel lang={lang} places={places} onShow={(id) => setOpenNode(places.find((place) => place.id === id)?.nodeId ?? null)} onAdd={isDm ? () => setDialog('place') : undefined} names={names} onNames={setNames} onClose={closePanel} />
  ) : panel === 'figures' ? (
    <FigurePanel
      lang={lang}
      access={access}
      isDm={isDm}
      faces={figures.faces}
      tokens={figures.tokens}
      placing={placingFigures}
      onPlace={(next) => {
        setOpenFigure(null);
        setPlacingFigures(next);
      }}
      onShow={showFigure}
      onChoosing={() => {
        setPlacingFigures(null);
        setChoosing(true);
      }}
      onClose={closePanel}
    />
  ) : panel === 'roads' ? (
    <RoadsSide lang={lang} access={access} roads={roads} scale={grid && cell ? { grid, cell } : null} drawn={drawing !== null} busy={saving} onScale={isDm && open ? () => void openGrid() : undefined} onClose={closePanel} />
  ) : panel === 'map' && open ? (
    <ThisMapPanel lang={lang} title={item.title} folder={item.folder} seenBy={shownTo} scale={scale ?? (grid ? t.grid.noScale : t.open.noGrid)} busy={saving} onAudience={() => setDialog('audience')} onEdit={() => setDialog('edit')} onGrid={() => void openGrid()} onDraw={drawing?.open} onClose={closePanel} />
  ) : null;
  const canMeasure = grid !== null && (cell !== null || seesGrid) && !gridding.open;
  const { fight } = figures;
  // A drawn town or house from before the switch "Für Reisen nutzen" is none for travelling either
  const travels = !item.marks.roads.off && (item.marks.roads.lines.length > 0 || (isDm && open !== null && !(drawing && cell?.unit === 'ft')));
  const tools = [
    (isDm || places.length > 0) && { name: 'places', icon: 'map-pin' as const, label: t.open.tools.places, panel: true, on: panel === 'places', run: () => toggle('places') },
    travels && { name: 'roads', icon: mapIcon('route'), label: t.open.tools.roads, panel: true, on: panel === 'roads', run: () => toggle('roads') },
    (isDm || figures.tokens.length > 0) && { name: 'figures', icon: 'users' as const, label: figureTexts.title, panel: true, on: panel === 'figures', run: () => toggle('figures') },
    canMeasure && { name: 'measure', icon: mapIcon('ruler'), label: t.open.tools.measure, mode: true, on: measure.active, run: () => (measure.active ? measure.stop() : (clear(), measure.start())) },
    isDm && open && { name: 'fog', icon: 'fog' as const, label: t.open.tools.fog, run: () => (fogged ? setInFog(true) : setDialog('fog')) },
    isDm && open && { name: 'map', icon: 'layers' as const, label: t.open.tools.map, panel: true, on: panel === 'map' || gridding.open, run: () => toggle('map') },
  ].filter((tool) => tool !== false && tool !== null);
  // Whoever moved a figure once knows it
  const hinted = !isDm && !moved && figures.tokens.some(({ own, movable }) => own && movable);
  return (
    <MapPage
      ref={root}
      back={{ label: backTo, run: () => onOpen(parent?.id ?? null) }}
      trail={
        <nav className="realm-map__path" aria-label={t.open.path}>
          <button type="button" className="realm-map__crumb" onClick={() => onOpen(null)}>
            {t.open.all}
          </button>
          {above.map((map) => (
            <button key={map.id} type="button" className="realm-map__crumb" onClick={() => onOpen(map.id)}>
              {map.title}
            </button>
          ))}
        </nav>
      }
      title={item.title}
      phoneLine={fight ? (fight.round > 0 ? formatMessage(figureTexts.fight.headRound, { round: fight.round }) : figureTexts.fight.head) : scale}
      side={side}
      placing={taken}
      tools={(hinted || tools.length > 0) && (
        <>
          {hinted && <p className="realm-map-tools__hint">{t.open.tools.own}</p>}
          {tools.map(({ run, ...tool }) => (
            <MapToolButton key={tool.name} {...tool} onClick={run} />
          ))}
        </>
      )}
      menu={fight && tools.length > 0 && <ActionMenu label={t.open.tools.menu} items={tools.map(({ name, icon, label, on, run }) => ({ id: name, label, icon, selected: on, onSelect: run }))} />}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || dialog) return;
        if (measure.active) measure.stop();
        else if (gridding.tool) gridding.dropTool();
        else if (gridding.open) gridding.close();
        else if (placing !== null) setPlacing(null);
        else if (placingFigures) setPlacingFigures(null);
        else if (fightToPlace) setFightToPlace(null);
        else if (openFigure !== null) closeFigure();
        else if (openNode !== null) closeWindow();
        else if (choosing || figures.chosen.size > 0) stopChoosing();
        else if (panel && !roads.back()) closePanel();
      }}
    >
      <MapView
        lang={lang}
        title={item.title}
        scene={item.scene}
        north={item.north}
        bareNames={!names}
        line={scale}
        places={places}
        openPlace={shownFigure ? null : openMark}
        openPoint={shownFigure}
        onPlace={(id) => {
          setOpenFigure(null);
          setOpenNode(places.find((place) => place.id === id)?.nodeId ?? null);
        }}
        onEmpty={() => {
          setOpenNode(null);
          setOpenFigure(null);
        }}
        onPoint={measure.active ? measure.add : placing !== null ? put : placingNow ? putFigures : roads.onPoint}
        grid={seesGrid ? grid : null}
        over={over}
        onZoom={gridding.open ? setZoom : undefined}
        onMap={(controls) => (
          <>
            <FigureLayer
              lang={lang}
              tokens={figures.tokens}
              size={item.scene.size}
              grid={seesGrid ? grid : null}
              sized={grid}
              cell={cell}
              bare={figures.bare}
              controls={controls}
              fighting={figures.fight !== null}
              open={openFigure}
              chosen={figures.chosen}
              choosing={choosing}
              onOpen={(key) => (key === openFigure ? closeFigure() : showFigure(key))}
              onChoose={isDm ? figures.choose : undefined}
              onMove={onMove}
            />
            {panel === 'roads' && <RoadLayer lang={lang} roads={roads} controls={controls} />}
            {gridding.tool && gridding.grid && <GridFrame lang={lang} controls={controls} squares={gridding.grid.shape === 'square'} tool={gridding.tool} onChange={gridding.setTool} />}
            {last && measure.points.length > 1 && (
              <span className="realm-map-length" style={{ transform: `translate(calc(${last.x}px * var(--scale)), calc(${last.y}px * var(--scale)))` }} aria-hidden="true">
                <span>{measured(lang, measure.cells, cell)}</span>
              </span>
            )}
          </>
        )}
      >
        {figures.fight && figures.loaded && <FightBar lang={lang} access={access} isDm={isDm} fight={figures.fight} loaded={figures.loaded} stale={figures.stale} onChanged={figures.reloadFight} faces={figures.faces} tokens={figures.tokens} href={fightPath(publicId)} onShow={showFigure} />}
        {panel === 'roads' && roads.busy && <RoadBar lang={lang} roads={roads} busy={saving} />}
        {measure.active && <MeasureBar lang={lang} cell={cell} byGrid={seesGrid} measure={measure} />}
        {(placingNow || lineup.waiting) && (
          <Ask cancel={figureTexts.placing.cancel} onCancel={() => (placingFigures ? setPlacingFigures(null) : setFightToPlace(null))}>
            {!placingNow ? figureTexts.lineup.loading : placingNow.say ? placingNow.say : placingNow.name ? formatMessage(figureTexts.placing.one, { name: placingNow.name }) : figureTexts.placing.several}
          </Ask>
        )}
        {isDm && (choosing || figures.chosen.size > 0) && <FigureChosen lang={lang} figures={figures} onDone={stopChoosing} />}
        <FiguresNote lang={lang} figures={figures} />
        {placing === null && item.open && !mapRows(item.open).every(mayUse) && (
          <div className="realm-map__placing realm-map-panel">
            <FormerNote rows={mapRows(item.open)} isDm={isDm} className="min-w-0 flex-1" />
          </div>
        )}
        {placing !== null && (
          <Ask cancel={t.placing.cancel} onCancel={() => setPlacing(null)}>
            {formatMessage(t.placing.click, { name: nameOf(placing) })}
            {graph?.byId.get(placing)?.visibility !== 'party' && <span className="block text-xs text-fg-secondary">{formatMessage(t.placing.hiddenNote, { name: nameOf(placing) })}</span>}
          </Ask>
        )}
      </MapView>
      {dialog === 'place' && (
        <PutPlaceDialog
          lang={lang}
          access={access}
          graph={graph}
          reloadGraph={reloadGraph}
          onClose={() => setDialog(null)}
          onChosen={(nodeId) => {
            setDialog(null);
            clear();
            setPlacing(nodeId);
          }}
        />
      )}
      {dialog === 'edit' && whole && (
        <EditMapDialog
          lang={lang}
          access={access}
          item={whole}
          items={items}
          graph={graph}
          reloadGraph={reloadGraph}
          onDeleteDrawing={drawing?.remove}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await reload();
            setDialog(null);
          }}
          onDeleted={async () => {
            onOpen(null);
            await reload();
          }}
        />
      )}
      {dialog === 'fog' && open && (
        <FogDialog
          lang={lang}
          access={access}
          open={open}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await reload();
            setDialog(null);
            setInFog(true);
          }}
        />
      )}
      {dialog === 'audience' && whole && shownTo && (
        <MapAudienceDialog
          lang={lang}
          access={access}
          records={records}
          item={whole}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await reload();
            setDialog(null);
          }}
        />
      )}
    </MapPage>
  );
}

/** What the next click on the map is for, and the way out of it */
function Ask({ cancel, onCancel, children }: { cancel: string; onCancel: () => void; children: ReactNode }) {
  return (
    <div className="realm-map-bar realm-map-panel" role="status" data-map-panel="">
      <p className="min-w-0 flex-1 basis-48 text-fg">{children}</p>
      <Button variant="ghost" onClick={onCancel}>
        {cancel}
      </Button>
    </div>
  );
}
