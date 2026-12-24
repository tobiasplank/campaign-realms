/** Title, folder and place of a map in the forms (plan 09, building plan 5) */
import { useMemo, useState } from 'react';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import WorldPicker from '../world/WorldPicker';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/maps';
import '../../i18n/parts/world';
import { MAP_LIMITS } from '../../lib/maps/map';
import type { ListedMap } from '../../lib/maps/overview';
import { compareLabels } from '../../lib/ui/collate';
import type { WorldGraph } from '../../lib/world';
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

/** Values of the choice; a folder's own name follows after the prefix */
const NONE = 'none';
const NEW = 'new';
const FOLDER = 'folder:';

export default function MapFields({ lang, access, value, onChange, titleError, items, graph, reloadGraph, disabled = false }: MapFieldsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.maps.form;
  const folders = useMemo(() => [...new Set(items.map((map) => map.folder).filter(Boolean))].sort((a, b) => compareLabels(a, b, lang)), [items, lang]);
  const [naming, setNaming] = useState(false);
  const choice = naming ? NEW : value.folder ? `${FOLDER}${value.folder}` : NONE;
  return (
    <fieldset className="space-y-4" disabled={disabled}>
      <TextField label={t.title} value={value.title} onChange={(title) => onChange({ ...value, title })} maxLength={MAP_LIMITS.title} error={titleError} required />
      <SelectField
        label={t.folder}
        value={choice}
        options={[{ value: NONE, label: t.noFolder }, ...folders.map((name) => ({ value: `${FOLDER}${name}`, label: name })), { value: NEW, label: t.newFolder }]}
        onChange={(next) => {
          setNaming(next === NEW);
          onChange({ ...value, folder: next.startsWith(FOLDER) ? next.slice(FOLDER.length) : '' });
        }}
      />
      {naming && <TextField label={t.folderName} value={value.folder} onChange={(folder) => onChange({ ...value, folder })} maxLength={MAP_LIMITS.folder} />}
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
