/**
 * DM roles: the maps that can be presented (plan 07b), each only as players
 * may see it (src/lib/presentation/mapSheet.ts). Of a map with fog there is
 * one version for every group that sees something of it, opened from the view
 * this group gets. Loaded late, once the list opens or something of it waits
 * or lies on the table.
 */
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/presentation';
import { characterNames } from '../../lib/campaign/characterCards';
import { loadParties } from '../../lib/campaign/parties';
import { fetchCampaignRecords } from '../../lib/characters/client';
import { fetchFogGroups } from '../../lib/maps/fog/client';
import { isFogged, loadFogsOf, type FoggedMap, type GroupFog } from '../../lib/maps/fog/store';
import { openViews, seenMaps } from '../../lib/maps/fog/views';
import { loadMaps, type OpenMap } from '../../lib/maps/marksStore';
import { sceneOfMap, type MapScene } from '../../lib/maps/view/scene';
import { seenSheet, wholeSheet, type MapSheet, type ShowableMap } from '../../lib/presentation/mapSheet';
import { stageIdOf, stateOf } from '../../lib/presentation/mapStore';
import { namesForAll } from '../../lib/presentation/sheet';
import type { Opened } from '../../lib/presentation/store';
import { localize } from '../../lib/srd/content';
import { compareLabels } from '../../lib/ui/collate';
import { loadWorldNodes } from '../../lib/world';

export interface MapVersion extends ShowableMap {
  /** Whose view of the fog it is; empty for a map without fog */
  name: string;
}

export interface PresentMap {
  id: string;
  /** For the DM; players read a title only where everyone may read the map */
  title: string;
  detail: string;
  /** Everyone sees the same of it where it belongs anyway */
  open: boolean;
  words: string;
  fog: boolean;
  /** The whole map, for the small picture in the DM's list */
  scene: MapScene;
  /** Empty while nothing is uncovered for anybody */
  versions: readonly MapVersion[];
  /** Ids it may lie on the table with, also those nothing can be shown for any more */
  stageIds: readonly string[];
}

/** Names of the groups a map can be uncovered for, by `p:<party>` and `c:<character>` */
async function groupNames({ campaignId, keys, identity }: Opened, lang: Locale): Promise<Map<string, string>> {
  const [parties, characters] = await Promise.all([
    loadParties(campaignId, keys, identity, (text) => localize(text, lang, ['en'])),
    fetchCampaignRecords(campaignId).then((records) => characterNames(campaignId, records, identity)),
  ]);
  return new Map([...parties.map(({ id, name }) => [`p:${id}`, localize(name, lang, ['en'])] as const), ...[...characters].map(([id, name]) => [`c:${id}`, name] as const)]);
}

export interface MapRows {
  list: PresentMap[];
  /** Ids on the table of what can't be opened right now, such as a view that is just being replaced: whether it may still be shown is not known */
  unclear: string[];
}

/** `lying`: only the map with this id on the table, with this one version; `unclear` then says nothing about others */
export async function loadMapRows(context: Opened, lang: Locale, lying?: string): Promise<MapRows> {
  const { campaignId, keys, identity } = context;
  const t = getTranslations(lang).presentation;
  const [{ maps: all, locked }, nodes] = await Promise.all([loadMaps(campaignId, keys, identity), loadWorldNodes(campaignId, keys, identity)]);
  const names = namesForAll(nodes, []).world;
  const isWanted = async (mapId: string, group: string | null) => lying === undefined || (await stageIdOf(context, mapId, group)) === lying;
  const only = async <T,>(list: readonly T[], test: (one: T) => Promise<boolean>) => {
    const answers = await Promise.all(list.map(test));
    return list.filter((_, index) => answers[index]);
  };
  // Whose view of a map with fog lies there is only known once its groups are
  const maps = await only(all, async (map) => isFogged(map) || isWanted(map.id, null));
  const fogged = maps.filter(isFogged);
  // By name, also those whose fog can't be opened: without them such a map would look gone
  const known = fogged.length + locked.length > 0 ? await fetchFogGroups(campaignId) : [];
  const groupsOf = (mapId: string) => known.filter(({ map }) => map === mapId).map(({ group }) => group);
  const [fogs, groups] = fogged.length > 0 ? await Promise.all([loadFogsOf(context, fogged), groupNames(context, lang)]) : [new Map<string, PromiseSettledResult<GroupFog[]>>(), new Map<string, string>()];

  const version = async (mapId: string, group: string | null, sheet: MapSheet, name: string): Promise<MapVersion> => ({ stageId: await stageIdOf(context, mapId, group), state: await stateOf(context, sheet), sheet, name });

  const drawn = [...fogs].flatMap(([mapId, found]) => (found.status === 'fulfilled' ? found.value.filter(({ fog }) => fog.files.length > 0).map((own) => ({ mapId, ...own })) : []));
  const heads = await only(drawn, ({ mapId, group }) => isWanted(mapId, group));
  const { views } = heads.length > 0 ? await openViews(campaignId, heads.map(({ view, head }) => ({ id: view, ...head.payload }))) : { views: [] };
  const seenBy = async (map: FoggedMap, { view, group, fog }: GroupFog): Promise<MapVersion | null> => {
    const [seen] = seenMaps(views.filter(({ id }) => id === view));
    return seen ? version(map.id, group, seenSheet(seen, names, fog.picture), groups.get(group) ?? t.map.group) : null;
  };

  const shut = [
    ...locked.flatMap(({ id }) => [null, ...groupsOf(id)].map((group) => ({ id, group }))),
    ...fogged.flatMap(({ id }) => {
      const found = fogs.get(id);
      const own = found?.status === 'fulfilled' ? found.value : [];
      const clear = own.filter(({ view, fog }) => fog.files.length === 0 || views.some((one) => one.id === view));
      return groupsOf(id).filter((group) => !clear.some((one) => one.group === group)).map((group) => ({ id, group }));
    }),
  ];

  const rowOf = async (map: OpenMap): Promise<PresentMap> => {
    const { payload, record } = map.map;
    const open = !payload.fog && record?.visibility === 'party';
    const row = { id: map.id, title: payload.title, open, scene: sceneOfMap(payload.picture), words: `${payload.title} ${payload.folder}`.toLowerCase(), fog: payload.fog !== undefined };
    const detail = (...parts: (string | false)[]) => [payload.folder, ...parts].filter(Boolean).join(' · ');
    const whole = await stageIdOf(context, map.id, null);
    if (!isFogged(map)) {
      const sheet = wholeSheet(payload, record?.visibility ?? 'gm', names);
      return { ...row, detail: detail(!open && t.present.notOpen), versions: sheet ? [await version(map.id, null, sheet, '')] : [], stageIds: [whole] };
    }
    const found = fogs.get(map.id);
    // One map that can't be opened keeps no other from being shown
    if (found?.status === 'rejected') console.error('[presentation] Opening the fog of a map failed');
    const own = found?.status === 'fulfilled' ? found.value : [];
    const versions = (await Promise.all(own.map((fog) => seenBy(map, fog)))).filter((one): one is MapVersion => one !== null).sort((a, b) => compareLabels(a.name, b.name, lang));
    return { ...row, detail: detail(versions.length > 0 ? t.map.fog : t.map.covered), versions, stageIds: [whole, ...(await Promise.all([...new Set([...groupsOf(map.id), ...own.map(({ group }) => group)])].map((group) => stageIdOf(context, map.id, group))))] };
  };
  const [list, unclear] = await Promise.all([Promise.all(maps.map(rowOf)), Promise.all(shut.map(({ id, group }) => stageIdOf(context, id, group)))]);
  return { list: list.sort((a, b) => compareLabels(a.title, b.title, lang)), unclear };
}
