/** Overview of the maps (plan 09, building plan 4): folders, search and a preview picture of each map */
import { useMemo, useState, type ReactNode } from 'react';
import Button from '../base/Button';
import KeyEmpty from '../campaign/workspace/KeyEmpty';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { audienceOf } from '../../lib/maps/audience';
import { isFogged } from '../../lib/maps/fog/store';
import { mapFolders } from '../../lib/maps/overview';
import { formatMessage } from '../../lib/ui/format';
import type { WorldGraph } from '../../lib/world';
import '../../styles/maps.css';
import MapPreview from './MapPreview';
import type { MapItem } from './MapsApp';

interface MapOverviewProps {
  lang: Locale;
  items: readonly MapItem[];
  graph: WorldGraph | null;
  isDm: boolean;
  /** An open map lies over the page; the search stays as it is for the way back */
  covered: boolean;
  onOpen: (id: string) => void;
  onAdd: () => void;
  /** Drawings without a finished map */
  drafts?: ReactNode;
}

/** Below this many maps a search finds nothing the eye doesn't */
const SEARCH_FROM = 6;

export default function MapOverview({ lang, items, graph, isDm, covered, onOpen, onAdd, drafts }: MapOverviewProps) {
  const { page: t, open } = getTranslations(lang).maps;
  const [query, setQuery] = useState('');
  const folders = useMemo(() => mapFolders(items, query, graph, lang), [items, query, graph, lang]);
  const add = (
    <Button variant="primary" icon="plus" onClick={onAdd}>
      {t.add}
    </Button>
  );
  if (items.length === 0 && !drafts) {
    return (
      <KeyEmpty rows={isDm ? ['map', 'map_drawing'] : ['map', 'map_view']} size="stage" art="empty-world" title={isDm ? t.empty.title : t.empty.playerTitle} action={isDm && add}>
        {isDm ? t.empty.text : t.empty.playerText}
      </KeyEmpty>
    );
  }
  return (
    <div className="space-y-6" hidden={covered}>
      <div className="flex flex-wrap items-center gap-3">
        {isDm && add}
        {items.length >= SEARCH_FROM && <SearchField className="min-w-0 flex-1 basis-60" label={t.search} value={query} onChange={setQuery} placeholder={t.search} clearLabel={t.clearSearch} hideLabel />}
      </div>
      {drafts}
      {items.length > 0 && folders.length === 0 && <p className="text-sm text-fg-muted">{t.nothingFound}</p>}
      {folders.map((folder) => (
        <section key={folder.name} className="space-y-3">
          {(folder.name || folders.length > 1) && <h2 className="font-serif text-lg font-bold text-heading">{folder.name || t.noFolder}</h2>}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4">
            {folder.maps.map((map) => {
              const place = map.marks.placeId === null ? null : graph?.byId.get(map.marks.placeId);
              const shownTo = map.open && (isFogged(map.open) ? 'fog' : audienceOf(map.open).shownTo);
              return (
                <li key={map.id}>
                  <button type="button" className="realm-map-card" data-map={map.id} aria-label={formatMessage(t.openMap, { title: map.title })} onClick={() => onOpen(map.id)}>
                    <MapPreview scene={map.scene} />
                    <span className="block space-y-0.5 px-4 py-3">
                      <span className="block font-serif text-base font-bold text-heading wrap-anywhere">{map.title}</span>
                      {place && (
                        <span className="flex items-center gap-1 text-xs text-fg-secondary">
                          <Icon name="map-pin" />
                          <span className="truncate">{place.payload.title}</span>
                        </span>
                      )}
                      {isDm && shownTo && (
                        <span className="flex items-center gap-1 text-xs text-fg-muted">
                          <Icon name={shownTo === 'fog' ? 'fog' : shownTo === 'gm' ? 'eye-off' : 'eye'} />
                          {open[shownTo]}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
