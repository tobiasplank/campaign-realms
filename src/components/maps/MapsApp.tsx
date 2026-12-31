/**
 * Maps page (plan 09, building plan 4): opens the campaign's maps and the
 * world register in the browser and shows the overview or, with `?map=<id>`,
 * one map over the whole page. The map itself, the upload and the forms load
 * when they are needed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import { useWorldGraph } from '../world/useWorldGraph';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/maps';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { MapGridSettings, MapPayload } from '../../lib/maps/map';
import { NO_ROADS } from '../../lib/maps/network/roads';
import { loadMaps, marksOf, type OpenMap } from '../../lib/maps/marksStore';
import { loadSeenMaps, type SeenMap } from '../../lib/maps/fog/views';
import { isMapGone, keepScenes, type ListedMap } from '../../lib/maps/overview';
import { sceneOfMap, type MapScene } from '../../lib/maps/view/scene';
import type { LiveEditor } from '../../lib/realtime/live';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { whenIdle } from '../../lib/ui/whenIdle';
import { isUuid } from '../../lib/validate';
import { useDrawings } from './draw/useDrawings';
import MapOverview from './MapOverview';

const OpenMapPage = later(() => import('./OpenMapPage'), { spinner: true });
const DrawPage = later(() => import('./draw/DrawPage'), { spinner: true });
const DrawingDialog = later(() => import('./draw/DrawingDialog'));
const DraftList = later(() => import('./draw/DraftList'));
const WaysToMap = later(() => import('./draw/WaysToMap'));
const AddMapDialog = later(() => import('./AddMapDialog'));
const EditMapDialog = later(() => import('./EditMapDialog'));
const ShownMapWatch = later(() => import('../presentation/ShownMapWatch'), { start: 'idle' });
const MapAudienceDialog = later(() => import('./MapAudienceDialog'));

export interface MapsAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** In addresses */
  publicId: string;
  isDm: boolean;
  /** Characters a map can be shown to (DM roles) */
  records: CampaignCharacterRecord[];
  /** The DM roles, for those who draw together (DM roles) */
  editors: readonly LiveEditor[];
  /** Modules whose content the window at a place counts or shows */
  codex: boolean;
  quests: boolean;
  shops: boolean;
  presentation: boolean;
}

/** A map as lists and the open map use it */
export interface MapItem extends ListedMap {
  /** Null for players who see a part of a map with fog; `id` then stands for what they see, not for the map's row */
  open: OpenMap | null;
  scene: MapScene;
  /** What a map with fog is put together from, for players */
  views: SeenMap['views'] | null;
  /** Changes with the picture */
  version: string;
  north: number;
  /** Counted in the scene, as the marks */
  grid: MapGridSettings | null;
  cell: MapPayload['cell'];
}

/** A map whose row the reader has */
export type WholeMapItem = MapItem & { open: OpenMap };

const wholeItem = (open: OpenMap): MapItem => {
  const { title, folder, picture, north, grid, cell } = open.map.payload;
  return { id: open.id, title, folder, marks: marksOf(open), open, scene: sceneOfMap(picture), views: null, version: picture.key, north, grid, cell };
};

/** Whoever leaves a party loses its views at once, before any key changes */
const LIVE_TABLES = ['campaign_content', 'campaign_map_views', 'campaign_party_members'] as const;
/** A character that goes to somebody else or becomes an NPC takes its views along; every save of a sheet signals the same, so this one waits longer */
const CHARACTER_TABLES = ['characters'] as const;

function inAddress(name: 'map' | 'draw'): string | null {
  const id = new URLSearchParams(window.location.search).get(name);
  return isUuid(id) ? id.toLowerCase() : null;
}

export default function MapsApp(props: MapsAppProps) {
  return (
    <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
      {(identity) => (
        <>
          <Maps {...props} identity={identity} />
          {props.isDm && props.presentation && <ShownMapWatch lang={props.lang} campaignId={props.campaignId} identity={identity} />}
        </>
      )}
    </IdentityGate>
  );
}

function Maps(props: MapsAppProps & { identity: Identity }) {
  const { campaignId, identity, isDm, lang } = props;
  const t = getTranslations(lang).maps.page;
  const { keys, failed: keysFailed } = useCampaignKeys(campaignId, identity);
  const [loadFailed, setFailed] = useState(false);
  const failed = loadFailed || keysFailed;
  const [loaded, setLoaded] = useState<{ items: MapItem[]; locked: number; lockedIds: string[]; keyless: boolean } | null>(null);
  const [mapId, setMapId] = useState(() => inAddress('map'));
  /** The drawing that is open in the editor */
  const [drawingId, setDrawingId] = useState(() => (isDm ? inAddress('draw') : null));
  const guard = useRef<(() => void) | null>(null);
  /** The dialog for a new map is open; `placeId`: for the map of a place */
  const [adding, setAdding] = useState<{ placeId: string | null; way: 'draw' | 'upload' } | null>(null);
  /** A map the overview changes without opening it */
  const [changing, setChanging] = useState<{ id: string; what: 'edit' | 'audience' } | null>(null);
  const world = useWorldGraph(campaignId, keys, identity, lang);

  const drawn = useRef(drawingId);
  drawn.current = drawingId;
  const { drawings, reload: reloadDrawings } = useDrawings(campaignId, keys, identity, { enabled: isDm, open: drawingId });

  const reload = useCallback(async () => {
    if (!keys) return;
    try {
      // DM roles have every map whole
      const [{ maps, locked }, seen] = await Promise.all([loadMaps(campaignId, keys, identity), isDm ? { maps: [], locked: 0 } : loadSeenMaps(campaignId, keys, identity)]);
      const items = [...maps.map(wholeItem), ...seen.maps.map(({ places, ...map }): MapItem => ({ ...map, folder: '', marks: { placeId: null, places, links: [], roads: NO_ROADS }, open: null }))];
      setLoaded((before) => ({ items: keepScenes(before?.items ?? [], items), locked: locked.length + seen.locked, lockedIds: locked.map(({ id }) => id), keyless: keys.waiting.length > 0 }));
      setFailed(false);
    } catch (err) {
      console.error('[maps] Loading the maps failed:', err instanceof Error ? err.name : 'unknown');
      setFailed(true);
    }
  }, [campaignId, keys, identity, isDm]);
  useEffect(() => void reload(), [reload]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });
  // Only players' views of maps with fog have nothing to open
  const seesViews = loaded?.items.some(({ open }) => open === null) ?? false;
  useRealtime(campaignId, CHARACTER_TABLES, () => void reload(), { enabled: keys !== null && seesViews, throttleMs: 5000 });

  useEffect(() => {
    const back = () => {
      // What is not stored yet asks first, so the address goes back to the drawing
      if (guard.current && drawn.current) {
        window.history.pushState(null, '', `${window.location.pathname}?draw=${drawn.current}`);
        return guard.current();
      }
      setMapId(inAddress('map'));
      setDrawingId(isDm ? inAddress('draw') : null);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [isDm]);
  const show = useCallback((id: string | null, as: 'map' | 'draw' = 'map') => {
    window.history.pushState(null, '', `${window.location.pathname}${id ? `?${as}=${id}` : ''}`);
    setMapId(as === 'map' ? id : null);
    setDrawingId(as === 'draw' ? id : null);
  }, []);
  // Back in the overview the focus stands on the map that was open
  const left = useRef(mapId);
  useEffect(() => {
    if (mapId === null && left.current) document.querySelector<HTMLElement>(`[data-map="${left.current}"]`)?.focus();
    left.current = mapId;
  }, [mapId]);
  useEffect(() => whenIdle(() => OpenMapPage.preload()), []);

  const waiting = useDelayedFlag(!loaded && !failed);
  const item = useMemo(() => loaded?.items.find((map) => map.id === mapId) ?? null, [loaded, mapId]);
  if (!loaded || !keys) {
    if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
    return (
      <p className="flex min-h-6 items-center gap-2 text-sm text-fg-muted" role="status">
        {waiting && (
          <>
            <Icon name="loader" className="animate-spin text-accent" />
            {t.loading}
          </>
        )}
      </p>
    );
  }
  const { items, locked, lockedIds, keyless } = loaded;
  const lockedText = keyless ? { one: t.keylessOne, many: t.keylessMany } : { one: t.lockedOne, many: t.lockedMany };
  const missing = drawings?.missing ?? null;
  const drawingLocked = missing === null ? t.drawingLocked : missing === 'waiting' ? t.drawingWaits : t.drawingKeyless;
  const access = { campaignId, keys, identity };
  const drawing = drawings?.all.find(({ id }) => id === drawingId) ?? null;
  const sourceOf = (map: MapItem) => drawings && ([...drawings.all, ...drawings.locked].find((one) => one.mapId === map.id) ?? null);
  const source = item && sourceOf(item);
  const isLocked = (id: string) => drawings?.locked.some((one) => one.id === id) ?? false;
  const removeDrawing = async (id: string) => {
    const { deleteDrawing } = await import('../../lib/maps/drawing/drawings');
    await deleteDrawing(campaignId, id);
  };
  const itsDrawing = source
    ? {
        // Said here, so that nobody loses the map they are looking at
        open: () => (isLocked(source.id) ? showToast(drawingLocked, 'warning') : show(source.id, 'draw')),
        // Without the key nobody here knows what they would delete
        remove: missing === null ? () => removeDrawing(source.id) : undefined,
      }
    : null;
  const finished = async (mapId: string) => {
    await Promise.all([reload(), reloadDrawings()]);
    show(mapId);
  };
  const row = changing && items.find((map) => map.id === changing.id);
  const changed = row?.open ? { ...row, open: row.open } : null;
  const changedFrom = changed && sourceOf(changed);
  const stored = async () => {
    await reload();
    setChanging(null);
  };
  const add = (placeId: string | null) => setAdding({ placeId, way: isDm ? 'draw' : 'upload' });
  return (
    <div className="space-y-5">
      {failed && <Alert tone="danger">{t.loadFailed}</Alert>}
      {isMapGone(mapId, items, lockedIds) && <Alert tone="info">{t.gone}</Alert>}
      {locked > 0 && <Alert tone="warning">{locked === 1 ? lockedText.one : formatMessage(lockedText.many, { count: locked })}</Alert>}
      {drawingId && drawings && !drawing && (isLocked(drawingId) ? <Alert tone={missing === 'waiting' ? 'info' : 'warning'}>{drawingLocked}</Alert> : <Alert tone="info">{t.gone}</Alert>)}
      <MapOverview
        lang={lang}
        campaignId={campaignId}
        items={items}
        graph={world.graph}
        isDm={isDm}
        onChange={(map, what) => setChanging({ id: map.id, what })}
        covered={item !== null || drawing !== null}
        onOpen={show}
        onAdd={() => add(null)}
        drafts={isDm && drawings && drawings.drafts.length > 0 && ((query, none) => <DraftList lang={lang} campaignId={campaignId} drafts={drawings.drafts} keyless={missing !== null} onOpen={(id) => show(id, 'draw')} query={query} none={none} onDeleted={() => void reloadDrawings()} />)}
      />
      {isDm && drawing && <DrawPage key={drawing.id} items={items} lang={lang} access={access} drawing={drawing} editors={props.editors} graph={world.graph} reloadGraph={world.reload} guard={guard} map={items.find(({ id }) => id === drawing.mapId) ?? null} onClose={() => show(drawing.mapId)} onFinished={finished} />}
      {item && <OpenMapPage key={item.id} {...props} access={access} item={item} items={items} graph={world.graph} reloadGraph={world.reload} reload={reload} onOpen={show} onAdd={add} drawing={itsDrawing} knowsDrawing={async () => drawings !== null || reloadDrawings()} />}
      {changing?.what === 'edit' && changed && (
        <EditMapDialog
          lang={lang}
          access={access}
          item={changed}
          items={items}
          graph={world.graph}
          reloadGraph={world.reload}
          onDeleteDrawing={changedFrom && missing === null ? () => removeDrawing(changedFrom.id) : undefined}
          onClose={() => setChanging(null)}
          onSaved={stored}
          onDeleted={stored}
        />
      )}
      {changing?.what === 'audience' && changed && <MapAudienceDialog lang={lang} access={access} records={props.records} item={changed} onClose={() => setChanging(null)} onSaved={stored} />}
      {isDm && adding?.way === 'draw' && (
        <DrawingDialog
          lang={lang}
          access={access}
          graph={world.graph}
          reloadGraph={world.reload}
          items={items}
          placeId={adding.placeId}
          onWay={(way) => setAdding({ ...adding, way })}
          onClose={() => setAdding(null)}
          onDone={async (settings) => {
            const { createDrawing } = await import('../../lib/maps/drawing/drawings');
            const { id } = await createDrawing(campaignId, settings, keys, identity);
            await reloadDrawings();
            setAdding(null);
            show(id, 'draw');
          }}
        />
      )}
      {adding?.way === 'upload' && (
        <AddMapDialog
          ways={isDm && <WaysToMap lang={lang} value="upload" onChange={(way) => setAdding({ ...adding, way })} />}
          lang={lang}
          access={access}
          items={items}
          graph={world.graph}
          reloadGraph={world.reload}
          placeId={adding.placeId}
          onClose={() => setAdding(null)}
          onAdded={async (id) => {
            setAdding(null);
            await reload();
            show(id);
          }}
        />
      )}
    </div>
  );
}
