/**
 * DM roles, on the pages where something is hidden (maps, world; plan 07b):
 * a map on the table is a picture of its own, so what is hidden now still
 * shows there. Says so with the way to bring the table up to date. Draws
 * nothing itself; the page `table` says the same beside the map (MapNews.tsx).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/presentation';
import type { Identity } from '../../lib/crypto/identity';
import { hiddenNews, hidesMore, type MapSheet } from '../../lib/presentation/mapSheet';
import type { MapPiece } from '../../lib/presentation/mapPiece';
import { keepShown, shownSheet } from '../../lib/presentation/shownSheets';
import { loadStage, type Opened } from '../../lib/presentation/store';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { dismissToast, showLastingToast } from '../../lib/ui/toast';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { useActions } from './useActions';
import { useMaps } from './useLoaded';

interface Props {
  lang: Locale;
  campaignId: string;
  identity: Identity;
}

const TABLES = ['campaign_content'] as const;
const TOPIC = 'shown-map';

export default function ShownMapWatch({ lang, campaignId, identity }: Props) {
  const { keys } = useCampaignKeys(campaignId, identity);
  const context = useMemo(() => (keys ? { campaignId, keys, identity } : null), [campaignId, keys, identity]);
  const [piece, setPiece] = useState<MapPiece | null>(null);
  const run = useRef(0);
  const reload = useCallback(async () => {
    if (!context) return;
    const mine = ++run.current;
    try {
      const shown = (await loadStage(context))?.shown;
      if (mine === run.current) setPiece(shown?.type === 'map' ? shown : null);
    } catch (err) {
      console.error('[presentation] Looking for a shown map failed:', err instanceof Error ? err.name : 'unknown');
    }
  }, [context]);
  useEffect(() => void reload(), [reload]);
  useRealtime(campaignId, TABLES, () => void reload(), { enabled: context !== null, throttleMs: 1000 });
  return context && piece ? <Watch key={piece.id} lang={lang} context={context} piece={piece} reload={reload} /> : null;
}

function Watch({ lang, context, piece, reload }: { lang: Locale; context: Opened; piece: MapPiece; reload: () => Promise<void> }) {
  const t = getTranslations(lang).presentation;
  const maps = useMaps(context, true, true, lang, piece.id);
  /** Counts what the DM did here: a try that failed says it again */
  const [tries, setTries] = useState(0);
  const actions = useActions(
    context,
    [],
    t,
    async () => {
      await reload();
      setTries((count) => count + 1);
    },
    undefined,
    maps,
  );
  const act = useRef(actions);
  act.current = actions;
  /** The map when this page first saw this picture of it on the table */
  const first = useRef<{ image: string; sheet: MapSheet | null } | null>(null);
  /** What was said last; closed by the DM it is not said again until more is hidden */
  const told = useRef<{ image: string; tries: number; sheet: MapSheet | null } | null>(null);

  const { list, unclear } = maps;
  const image = piece.image.path;
  useEffect(() => {
    // What can't be opened right now may well still be shown: the next change tells
    if (!list || unclear.includes(piece.id)) return;
    const map = list.find(({ stageIds }) => stageIds.includes(piece.id));
    const version = map?.versions.find(({ stageId }) => stageId === piece.id) ?? null;
    const sheet = version?.sheet ?? null;
    if (version?.state === piece.state) keepShown(piece.state, version.sheet);
    if (first.current?.image !== image) first.current = { image, sheet };
    const news = hiddenNews(piece.state, shownSheet(piece.state), first.current.sheet, version);
    if (!news) {
      told.current = null;
      dismissToast(TOPIC);
      return;
    }
    const last = told.current;
    if (last && last.image === image && last.tries === tries && !(last.sheet && (!sheet || hidesMore(last.sheet, sheet)))) return;
    told.current = { image, tries, sheet };
    const action = map && version ? { label: t.map.renew, run: () => void act.current.renewMap(map, piece.id) } : { label: t.clear, run: () => void act.current.clear() };
    const text = !map ? t.map.closed : formatMessage(news === 'hidden' ? t.map.stillHidden : t.map.stillClosed, { title: map.title });
    showLastingToast(text, action, 'warning', TOPIC);
  }, [list, unclear, piece.id, piece.state, image, tries, t]);
  useEffect(() => () => dismissToast(TOPIC), []);
  return null;
}
