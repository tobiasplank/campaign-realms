/**
 * Overview of the maps (plan 09, building plan 4; redesign stage 8): preview
 * pictures with title, folder and who sees the map. Wide windows show all of
 * them beside each other with search and "Add map" in the head of the page,
 * phones under the names of their folders, which fold.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import HeaderPart from '../campaign/workspace/HeaderPart';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import Icon from '../base/Icon';
import ModuleNew from '../base/ModuleNew';
import SearchField from '../base/SearchField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { audienceOf } from '../../lib/maps/audience';
import { fetchMapStorage, type MapStorage } from '../../lib/maps/client';
import { isFogged } from '../../lib/maps/fog/store';
import { mapFolders } from '../../lib/maps/overview';
import { formatBytes } from '../../lib/storage/quota';
import { formatMessage } from '../../lib/ui/format';
import type { WorldGraph } from '../../lib/world';
import '../../styles/maps.css';
import MapPreview from './MapPreview';
import type { MapItem, WholeMapItem } from './MapsApp';
import { useWide } from '../../lib/ui/useWide';

interface MapOverviewProps {
  lang: Locale;
  campaignId: string;
  items: readonly MapItem[];
  graph: WorldGraph | null;
  isDm: boolean;
  /** An open map lies over the page; the search stays as it is for the way back */
  covered: boolean;
  onOpen: (id: string) => void;
  onAdd: () => void;
  onChange: (item: WholeMapItem, what: 'edit' | 'audience') => void;
  /** Drawings without a finished map, those the search finds; `none` where it finds neither */
  drafts?: ((query: string, none: ReactNode) => ReactNode) | false | null;
}

/** Below this many maps a search finds nothing the eye doesn't */
const SEARCH_FROM = 4;

export default function MapOverview({ lang, campaignId, items, graph, isDm, covered, onOpen, onAdd, onChange, drafts }: MapOverviewProps) {
  const { page: t, open, seen, seenIn } = getTranslations(lang).maps;
  const wide = useWide();
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [storage, setStorage] = useState<MapStorage | null>(null);
  const folders = useMemo(() => mapFolders(items, query, graph, lang), [items, query, graph, lang]);
  const count = items.length;
  // Without an answer the number of maps stands alone
  useEffect(() => {
    if (!isDm) return;
    let active = true;
    fetchMapStorage(campaignId)
      .then((room) => active && setStorage(room))
      .catch((err: unknown) => console.error('[maps] Loading the room for maps failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId, isDm, count]);

  const add = (
    <Button variant="primary" className="w-full" onClick={onAdd}>
      {t.add}
    </Button>
  );
  if (count === 0 && !drafts) {
    return (
      <KeyEmpty rows={isDm ? ['map', 'map_drawing'] : ['map', 'map_view']} size="stage" art="empty-world" title={isDm ? t.empty.title : t.empty.playerTitle} action={isDm && add}>
        {isDm ? t.empty.text : t.empty.playerText}
      </KeyEmpty>
    );
  }
  const maps = count === 1 ? t.oneMap : formatMessage(t.manyMaps, { count });
  const search = count >= SEARCH_FROM && <SearchField className="min-w-0 flex-1 basis-60" label={t.search} value={query} onChange={setQuery} placeholder={t.search} clearLabel={t.clearSearch} hideLabel />;
  const card = (map: MapItem) => {
    const whole = map.open && { ...map, open: map.open };
    const shownTo = whole && (isFogged(whole.open) ? 'fog' : audienceOf(whole.open).shownTo);
    // Under the name of its folder a card doesn't repeat it
    const folder = wide ? map.folder : '';
    const line = isDm && shownTo ? (folder ? formatMessage(seenIn[shownTo], { folder }) : seen[shownTo]) : folder;
    return (
      <li key={map.id} className="realm-map-card">
        <button type="button" className="realm-map-card__open" data-map={map.id} aria-label={formatMessage(t.openMap, { title: map.title })} onClick={() => onOpen(map.id)}>
          <MapPreview scene={map.scene} />
          <span className="realm-map-card__title">{map.title}</span>
          {line && <span className="block text-2xs text-fg-secondary">{line}</span>}
        </button>
        {isDm && whole && (
          <div className="realm-map-card__menu">
            <ActionMenu
              label={formatMessage(t.menu, { title: map.title })}
              items={[
                { id: 'edit', label: open.edit, icon: 'pencil', onSelect: () => onChange(whole, 'edit') },
                // Who sees which part of a map with fog is decided by uncovering it
                ...(shownTo === 'fog' ? [] : [{ id: 'audience', label: open.seenBy, icon: 'eye' as const, onSelect: () => onChange(whole, 'audience') }]),
              ]}
            />
          </div>
        )}
      </li>
    );
  };
  const none = count > 0 && folders.length === 0 && <p className="text-sm text-fg-secondary">{t.nothingFound}</p>;
  return (
    <div className="space-y-8" hidden={covered}>
      {!covered && (
        <>
          <HeaderPart place="line">{storage ? formatMessage(t.room, { maps, used: formatBytes(storage.used, lang), limit: formatBytes(storage.limit, lang) }) : maps}</HeaderPart>
          <HeaderPart place="actions">
            {search}
            {isDm && <div className="max-lg:hidden">{add}</div>}
          </HeaderPart>
          {isDm && <ModuleNew>{add}</ModuleNew>}
        </>
      )}
      {wide || folders.every(({ name }) => !name) ? (
        <ul className="realm-map-cards">{folders.flatMap((folder) => folder.maps.map(card))}</ul>
      ) : (
        folders.map(({ name, maps: inside }) => {
          const shut = folded.has(name);
          return (
            <section key={name} className="space-y-2">
              <h2>
                <button
                  type="button"
                  className="realm-map-folder"
                  aria-expanded={!shut}
                  onClick={() => {
                    const next = new Set(folded);
                    if (!next.delete(name)) next.add(name);
                    setFolded(next);
                  }}
                >
                  <span className="min-w-0 wrap-anywhere">{name || t.noFolder}</span>
                  <Icon name={shut ? 'chevron-right' : 'chevron-down'} className="shrink-0" />
                </button>
              </h2>
              {!shut && <ul className="realm-map-cards">{inside.map(card)}</ul>}
            </section>
          );
        })
      )}
      {drafts ? drafts(query, none) : none}
    </div>
  );
}
