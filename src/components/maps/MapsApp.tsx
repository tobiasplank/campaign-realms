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
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import { loadMaps, marksOf, type OpenMap } from '../../lib/maps/marksStore';
import type { ListedMap } from '../../lib/maps/overview';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { useDelayedFlag } from '../../lib/ui/useDelayedFlag';
import { whenIdle } from '../../lib/ui/whenIdle';
import { isUuid } from '../../lib/validate';
import MapOverview from './MapOverview';

const OpenMapPage = later(() => import('./OpenMapPage'), { spinner: true });
// Not for members yet: nothing is stored (plan 20261224_plan_map_drawing.md, step 6)
const DrawPage = import.meta.env.DEV ? later(() => import('./draw/DrawPage'), { spinner: true }) : null;
const AddMapDialog = later(() => import('./AddMapDialog'));

export interface MapsAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  /** Characters a map can be shown to (DM roles) */
  records: CampaignCharacterRecord[];
  /** Modules whose content the window at a place counts or shows */
  codex: boolean;
  quests: boolean;
  shops: boolean;
}

/** A map with its marks, as lists and the open map use it */
export interface MapItem extends ListedMap {
  open: OpenMap;
}

const LIVE_TABLES = ['campaign_content'] as const;

function mapInAddress(): string | null {
  const id = new URLSearchParams(window.location.search).get('map');
  return isUuid(id) ? id.toLowerCase() : null;
}

export default function MapsApp(props: MapsAppProps) {
  return (
    <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
      {(identity) => <Maps {...props} identity={identity} />}
    </IdentityGate>
  );
}

function Maps(props: MapsAppProps & { identity: Identity }) {
  const { campaignId, identity, isDm, lang } = props;
  const t = getTranslations(lang).maps.page;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<{ items: MapItem[]; locked: number } | null>(null);
  const [mapId, setMapId] = useState(mapInAddress);
  /** The upload is open; `placeId`: for the map of a place */
  const [adding, setAdding] = useState<{ placeId: string | null } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const world = useWorldGraph(campaignId, keys, identity, lang);

  useEffect(() => {
    let active = true;
    ensureCampaignKeys(campaignId, identity)
      .then((opened) => active && setKeys(opened))
      .catch((err: unknown) => {
        console.error('[maps] Opening the campaign keys failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity]);

  const reload = useCallback(async () => {
    if (!keys) return;
    try {
      const { maps, locked } = await loadMaps(campaignId, keys, identity);
      setLoaded({ items: maps.map((open) => ({ id: open.id, title: open.map.payload.title, folder: open.map.payload.folder, marks: marksOf(open), open })), locked: locked.length });
      setFailed(false);
    } catch (err) {
      console.error('[maps] Loading the maps failed:', err instanceof Error ? err.name : 'unknown');
      setFailed(true);
    }
  }, [campaignId, keys, identity]);
  useEffect(() => void reload(), [reload]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: keys !== null, throttleMs: 1000 });

  useEffect(() => {
    const back = () => setMapId(mapInAddress());
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const show = useCallback((id: string | null) => {
    window.history.pushState(null, '', `${window.location.pathname}${id ? `?map=${id}` : ''}`);
    setMapId(id);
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
  const { items, locked } = loaded;
  const access = { campaignId, keys, identity };
  return (
    <div className="space-y-5">
      {failed && <Alert tone="danger">{t.loadFailed}</Alert>}
      {mapId && !item && <Alert tone="info">{t.gone}</Alert>}
      {locked > 0 && <Alert tone="warning">{locked === 1 ? t.lockedOne : formatMessage(t.lockedMany, { count: locked })}</Alert>}
      <MapOverview lang={lang} items={items} graph={world.graph} isDm={isDm} covered={item !== null || drawing} onOpen={show} onAdd={() => setAdding({ placeId: null })} onDraw={DrawPage && isDm ? () => setDrawing(true) : undefined} />
      {DrawPage && drawing && <DrawPage lang={lang} onClose={() => setDrawing(false)} />}
      {item && <OpenMapPage key={item.id} {...props} access={access} item={item} items={items} graph={world.graph} reloadGraph={world.reload} reload={reload} onOpen={show} onAdd={(placeId) => setAdding({ placeId })} />}
      {adding && (
        <AddMapDialog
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
