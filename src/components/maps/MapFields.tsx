/** Title, folder and place of a map in the forms (plan 09, building plan 5) */
import TextField from '../base/TextField';
import WorldPicker from '../world/WorldPicker';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/maps';
import '../../i18n/parts/world';
import { MAP_LIMITS } from '../../lib/maps/map';
import type { ListedMap } from '../../lib/maps/overview';
import type { WorldGraph } from '../../lib/world';
import FolderField from './FolderField';
import type { MapAccess } from './OpenMapPage';

export interface MapDetails {
  title: string;
  folder: string;
  placeId: string | null;
}

interface MapFieldsProps {
  lang: Locale;
  access: MapAccess;
  value: MapDetails;
  onChange: (value: MapDetails) => void;
  titleError: string | null;
  items: readonly ListedMap[];
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  disabled?: boolean;
}

export default function MapFields({ lang, access, value, onChange, titleError, items, graph, reloadGraph, disabled = false }: MapFieldsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.maps.form;
  return (
    <fieldset className="space-y-4" disabled={disabled}>
      <TextField label={t.title} value={value.title} onChange={(title) => onChange({ ...value, title })} maxLength={MAP_LIMITS.title} error={titleError} required />
      <FolderField lang={lang} value={value.folder} onChange={(folder) => onChange({ ...value, folder })} items={items} />
      <div className="space-y-1">
        <WorldPicker
          label={t.place}
          graph={graph}
          value={value.placeId}
          onChange={(placeId) => onChange({ ...value, placeId })}
          kind="place"
          labels={dictionary.world}
          types={dictionary.codex.types}
          create={{ ...access, onCreated: reloadGraph }}
        />
        <p className="text-2xs text-fg-muted">{t.placeHint}</p>
      </div>
    </fieldset>
  );
}
