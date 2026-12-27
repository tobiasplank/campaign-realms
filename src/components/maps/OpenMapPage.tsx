/**
 * One open map over the whole page (plan 09, building plan 4 to 7): the way
 * back through the maps, the window at a place and, for DM roles, putting
 * places on it and choosing who sees it. A hidden place goes into the part
 * players never get, `saveMarks` decides that.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/maps';
import '../../i18n/parts/mapFigures';
import { mapIcon } from '../../lib/icons/maps';
import { fightPath } from '../../lib/campaign/invites';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { ContentRequestError, requestContentOutline } from '../../lib/campaignContent/client';
import type { Identity } from '../../lib/crypto/identity';
import { audienceOf } from '../../lib/maps/audience';
import { isFogged } from '../../lib/maps/fog/store';
import type { Point } from '../../lib/maps/grid';
import { takeFight } from '../../lib/maps/figures/lineup';
import { MAP_LIMITS } from '../../lib/maps/map';
import type { MapMarks } from '../../lib/maps/marks';
import { knownFrom, MapMarksError, saveMarks, type MapSettings } from '../../lib/maps/marksStore';
import { mapOfPlace, mapsAbove, withoutPlace, withPlace } from '../../lib/maps/overview';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { WorldGraph } from '../../lib/world';
import styles from '../../styles/maps.late.css?url';
import type { MapItem, MapsAppProps } from './MapsApp';
import MapView, { type ShownPlace } from './MapView';
import MeasureBar, { measured } from './MeasureBar';
import type { PlaceSources } from './placeSources';
import PlaceWindow from './PlaceWindow';
import FigureLayer from './figures/FigureLayer';
import type { Placing } from './figures/FigurePanel';
import FiguresNote from './figures/FiguresNote';
import { useLineup } from './figures/useLineup';
import { useFigures } from './figures/useFigures';
import { useRoomyItem } from './figures/useRoomyItem';
import GridFrame from './GridFrame';
import { useGridSettings } from './useGridSettings';
import { drawWay, useMeasure } from './useMeasure';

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
const PutPlaceDialog = later(() => import('./PutPlaceDialog'));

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
  drawing: { open: () => void; remove: () => Promise<void> } | null;
  /** Waits until it is certain whether there is one; false: that can't be told now */
  knowsDrawing: () => Promise<boolean>;
}

const LIVE_TABLES = ['campaign_content'] as const;
type Dialog = 'edit' | 'audience' | 'fog' | 'place';

export default function OpenMapPage({ access, item: asStored, items, graph, reloadGraph, reload, onOpen, onAdd, drawing, knowsDrawing, isDm, userId, publicId, lang, records, codex, quests, shops }: OpenMapPageProps) {
  const { maps: t, mapFigures: figureTexts } = getTranslations(lang);
  const { item, onSpots } = useRoomyItem(asStored);
  const root = useRef<HTMLDivElement>(null);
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
    void change(
      withPlace(item.marks, nodeId, point, () => crypto.randomUUID()),
      formatMessage(t.place.stored, { name: nameOf(nodeId) }),
    );
  };

  const gridding = useGridSettings(item.scene.size);
  const [zoom, setZoom] = useState(100);
  const { grid, cell } = gridding.open ? gridding : item;
  // Players see lines only when a DM shows them; a way along them would tell them otherwise
  const seesGrid = grid !== null && (isDm || grid.shown);
  const measure = useMeasure(grid, seesGrid);
  const last = measure.points.at(-1);
  const known = gridding.tool?.kind === 'known' ? gridding.tool : null;
  const knownWay = useMemo(() => known && drawWay([known.from, known.to]), [known]);
  const newest = useRef(item);
  newest.current = item;
  /** The panel of the figures is open */
  const [listing, setListing] = useState(false);
  const [placingFigures, setPlacingFigures] = useState<Placing | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [openFigure, setOpenFigure] = useState<string | null>(null);
  /** The page of the fight sent a DM role here to put it on this map */
  const [fightToPlace, setFightToPlace] = useState(() => (isDm ? takeFight(item.id) : null));
  const figures = useFigures({ lang, access, item, userId, publicId, isDm, grid: seesGrid ? grid : null, needed: listing || fightToPlace !== null, fighting: fightToPlace !== null, onSpots });
  const lineup = useLineup(lang, access, fightToPlace, figures, () => setFightToPlace(null));
  const placingNow = placingFigures ?? lineup.placing;
  const shownFigure = openFigure === null ? undefined : figures.tokens.find(({ key }) => key === openFigure);
  const showFigure = (key: string) => {
    setOpenNode(null);
    setOpenFigure(key);
    // On phones the panel would cover both
    if (!window.matchMedia('(min-width: 40rem)').matches) setListing(false);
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
    setListing(false);
    stopChoosing();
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
  if (fogged && inFog) return <FogPage userId={userId} publicId={publicId} lang={lang} access={access} item={item} open={fogged} records={records} graph={graph} places={places} reload={reload} onClose={() => setInFog(false)} />;
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- Escape closes what is open; everything in here has its own controls
    <div
      ref={root}
      className="realm-map-page"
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
        else if (listing) setListing(false);
      }}
    >
      <MapView
        lang={lang}
        title={item.title}
        scene={item.scene}
        north={item.north}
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
        onPoint={measure.active ? measure.add : placing !== null ? put : placingNow ? putFigures : undefined}
        grid={seesGrid ? grid : null}
        over={measure.over ?? knownWay}
        onZoom={gridding.open ? setZoom : undefined}
        onMeasure={grid && (cell || seesGrid) && !measure.active && !gridding.open ? () => (clear(), measure.start()) : undefined}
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
              open={openFigure}
              chosen={figures.chosen}
              choosing={choosing}
              onOpen={(key) => (key === openFigure ? closeFigure() : showFigure(key))}
              onChoose={isDm ? figures.choose : undefined}
              onMove={figures.move}
            />
            {gridding.tool && gridding.grid && <GridFrame lang={lang} controls={controls} squares={gridding.grid.shape === 'square'} tool={gridding.tool} onChange={gridding.setTool} />}
            {last && measure.points.length > 1 && (
              <span className="realm-map-length" style={{ transform: `translate(calc(${last.x}px * var(--scale)), calc(${last.y}px * var(--scale)))` }} aria-hidden="true">
                <span>{measured(lang, measure.cells, cell)}</span>
              </span>
            )}
          </>
        )}
        window={
          shownFigure ? (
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
          ) : (
          shownNode &&
          graph && (
            <PlaceWindow
              lang={lang}
              node={shownNode}
              graph={graph}
              facts={facts}
              isDm={isDm}
              onMap={placeMap && (() => onOpen(placeMap.id))}
              hasMap={item.marks.places.some((place) => place.nodeId === shownNode.id && place.ownMap)}
              onClose={closeWindow}
              actions={[
                ...(placeMap ? [] : [{ id: 'map', label: t.place.createMap, icon: 'plus' as const, onSelect: () => onAdd(shownNode.id) }]),
                { id: 'move', label: t.place.move, icon: 'crosshair', disabled: saving, onSelect: () => (setOpenNode(null), setPlacing(shownNode.id)) },
                {
                  id: 'remove',
                  label: t.place.remove,
                  icon: 'trash',
                  tone: 'danger',
                  disabled: saving,
                  onSelect: () => {
                    setOpenNode(null);
                    void change(withoutPlace(item.marks, shownNode.id), formatMessage(t.place.removed, { name: shownNode.payload.title }));
                  },
                },
              ]}
            />
          ))
        }
      >
        <div className="realm-map__top">
        <div className="realm-map__head realm-map-panel">
          <Button variant="ghost" size="sm" data-map-back="" aria-label={formatMessage(t.open.back, { title: parent?.title ?? t.open.all })} title={formatMessage(t.open.back, { title: parent?.title ?? t.open.all })} onClick={() => onOpen(parent?.id ?? null)}>
            <Icon name="arrow-left" />
          </Button>
          <nav className="realm-map__path" aria-label={t.open.path}>
            <button type="button" className="realm-map__crumb" onClick={() => onOpen(null)}>
              {t.open.all}
            </button>
            {above.map((map) => (
              <button key={map.id} type="button" className="realm-map__crumb" onClick={() => onOpen(map.id)}>
                {map.title}
              </button>
            ))}
            <h2 className="truncate font-serif text-base font-bold text-heading">{item.title}</h2>
          </nav>
          {!isDm && figures.tokens.length > 0 && (
            <Button variant="ghost" size="sm" className="shrink-0" aria-expanded={listing} aria-label={figureTexts.panel.open} title={figureTexts.panel.open} onClick={() => (setOpenFigure(null), setListing(!listing))}>
              <Icon name="users" />
            </Button>
          )}
          {isDm && (
            <>
              {fogged && (
                <Button variant="ghost" size="sm" className="shrink-0" aria-label={t.open.fogTools} title={t.open.fogTools} onClick={() => setInFog(true)}>
                  <Icon name="fog" />
                  <span className="hidden md:inline">{t.open.fogTools}</span>
                </Button>
              )}
              {shownTo && (
                <Button variant="ghost" size="sm" className="shrink-0" aria-label={`${t.open.seenBy}: ${t.open[shownTo]}`} title={t.open.seenBy} onClick={() => setDialog('audience')}>
                  <Icon name={shownTo === 'gm' ? 'eye-off' : 'eye'} />
                  <span className="hidden md:inline">{t.open[shownTo]}</span>
                </Button>
              )}
              <ActionMenu
                label={t.open.menu}
                busy={saving}
                items={[
                  ...(drawing ? [{ id: 'draw', label: t.open.draw, icon: mapIcon('brush'), onSelect: drawing.open }] : []),
                  { id: 'figures', label: figureTexts.title, icon: 'users' as const, onSelect: () => (clear(), measure.stop(), gridding.close(), setListing(true)) },
                  { id: 'place', label: t.open.placeAdd, icon: 'map-pin', onSelect: () => setDialog('place') },
                  ...(fogged
                    ? [{ id: 'fog', label: t.open.fogTools, icon: 'fog' as const, onSelect: () => setInFog(true) }]
                    : [
                        { id: 'audience', label: t.open.seenBy, icon: 'eye' as const, onSelect: () => setDialog('audience') },
                        { id: 'fog', label: t.open.fogOn, icon: 'fog' as const, onSelect: () => setDialog('fog') },
                      ]),
                  { id: 'grid', label: t.grid.title, icon: mapIcon('grid-lines'), onSelect: () => void openGrid() },
                  { id: 'edit', label: t.open.edit, icon: 'pencil', onSelect: () => setDialog('edit') },
                ]}
              />
            </>
          )}
        </div>
        {figures.fight && figures.loaded && <FightBar lang={lang} access={access} isDm={isDm} fight={figures.fight} loaded={figures.loaded} stale={figures.stale} onChanged={figures.reloadFight} faces={figures.faces} tokens={figures.tokens} href={fightPath(publicId)} onShow={showFigure} />}
        </div>
        {measure.active && <MeasureBar lang={lang} cell={cell} byGrid={seesGrid} measure={measure} />}
        {gridding.open && <GridPanel lang={lang} drawn={drawing !== null} fogged={fogged !== null} zoom={zoom} settings={gridding} busy={saving} onSave={() => void saveGrid()} onClose={gridding.close} />}
        {listing && (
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
            choosing={choosing}
            onChoosing={(next) => (next ? setChoosing(true) : stopChoosing())}
            onClose={() => {
              setListing(false);
              setPlacingFigures(null);
            }}
          />
        )}
        {(placingNow || lineup.waiting) && (
          <div className="realm-map__placing realm-map-panel" role="status">
            <p className="min-w-0 flex-1 px-2 text-sm text-fg">{!placingNow ? figureTexts.lineup.loading : placingNow.say ? placingNow.say : placingNow.name ? formatMessage(figureTexts.placing.one, { name: placingNow.name }) : figureTexts.placing.several}</p>
            <Button variant="secondary" size="sm" onClick={() => (placingFigures ? setPlacingFigures(null) : setFightToPlace(null))}>
              {figureTexts.placing.cancel}
            </Button>
          </div>
        )}
        {isDm && (choosing || figures.chosen.size > 0) && <FigureChosen lang={lang} figures={figures} onDone={stopChoosing} />}
        <FiguresNote lang={lang} figures={figures} />
        {placing !== null && (
          <div className="realm-map__placing realm-map-panel" role="status">
            <p className="min-w-0 flex-1 px-2 text-sm text-fg">
              {formatMessage(t.placing.click, { name: nameOf(placing) })}
              {graph?.byId.get(placing)?.visibility !== 'party' && <span className="block text-xs text-fg-secondary">{formatMessage(t.placing.hiddenNote, { name: nameOf(placing) })}</span>}
            </p>
            <Button variant="secondary" size="sm" onClick={() => setPlacing(null)}>
              {t.placing.cancel}
            </Button>
          </div>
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
      {dialog === 'audience' && whole && (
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
    </div>
  );
}
