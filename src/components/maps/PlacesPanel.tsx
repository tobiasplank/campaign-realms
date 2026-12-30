/** The places on an open map by name (redesign, stage 8): finding one, putting another on it, and whether the names show. Loaded when it is opened. */
import { useState } from 'react';
import Button from '../base/Button';
import SearchField from '../base/SearchField';
import Toggle from '../base/Toggle';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { compareLabels } from '../../lib/ui/collate';
import { MapPanel, MapRow } from './MapPage';
import type { ShownPlace } from './MapView';

interface PlacesPanelProps {
  lang: Locale;
  places: readonly ShownPlace[];
  onShow: (id: string) => void;
  /** Puts another place on the map; missing for players */
  onAdd?: () => void;
  names: boolean;
  onNames: (shown: boolean) => void;
  onClose: () => void;
}

/** Below this many a search finds nothing the eye doesn't */
const SEARCH_FROM = 8;

export default function PlacesPanel({ lang, places, onShow, onAdd, names, onNames, onClose }: PlacesPanelProps) {
  const { open: t, page } = getTranslations(lang).maps;
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLocaleLowerCase(lang);
  const found = places.filter(({ name }) => name.toLocaleLowerCase(lang).includes(wanted)).sort((one, other) => compareLabels(one.name, other.name, lang));
  return (
    <MapPanel title={t.tools.places} closeLabel={t.close} onClose={onClose} id="places">
      {places.length >= SEARCH_FROM && <SearchField label={t.findPlace} placeholder={t.findPlace} hideLabel clearLabel={page.clearSearch} value={query} onChange={setQuery} />}
      {found.length === 0 && <p className="text-fg-secondary">{places.length === 0 ? t.noPlaces : t.noPlace}</p>}
      {found.length > 0 && (
        <ul className="realm-surface realm-list-rule px-4">
          {found.map((place) => (
            <li key={place.id}>
              <MapRow icon={place.hidden ? 'eye-off' : 'map-pin'} title={place.name} line={place.hidden && t.hiddenPlace} onClick={() => onShow(place.id)} />
            </li>
          ))}
        </ul>
      )}
      {onAdd && (
        <Button variant="ghost" icon="plus" className="self-start justify-self-start" onClick={onAdd}>
          {t.placeAdd}
        </Button>
      )}
      {places.length > 0 && (
        <div className="realm-surface px-4 py-3">
          <Toggle label={t.names} checked={names} onChange={onNames} />
        </div>
      )}
    </MapPanel>
  );
}
