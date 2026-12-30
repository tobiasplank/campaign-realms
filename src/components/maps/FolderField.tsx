/** Folder of a map in the forms: one that is there, none, or a new one with its name (redesign, stage 8) */
import { useMemo, useState } from 'react';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import { MAP_LIMITS } from '../../lib/maps/map';
import type { ListedMap } from '../../lib/maps/overview';
import { compareLabels } from '../../lib/ui/collate';

interface FolderFieldProps {
  lang: Locale;
  value: string;
  onChange: (folder: string) => void;
  items: readonly ListedMap[];
}

/** Values of the choice; a folder's own name follows after the prefix */
const NONE = 'none';
const NEW = 'new';
const FOLDER = 'folder:';

export default function FolderField({ lang, value, onChange, items }: FolderFieldProps) {
  const t = getTranslations(lang).maps.form;
  const [naming, setNaming] = useState(false);
  // The folder of a drawing may have no map yet
  const folders = useMemo(() => [...new Set([...items.map((map) => map.folder), naming ? '' : value].filter(Boolean))].sort((a, b) => compareLabels(a, b, lang)), [items, value, naming, lang]);
  return (
    <>
      <SelectField
        label={t.folder}
        value={naming ? NEW : value ? `${FOLDER}${value}` : NONE}
        options={[{ value: NONE, label: t.noFolder }, ...folders.map((name) => ({ value: `${FOLDER}${name}`, label: name })), { value: NEW, label: t.newFolder }]}
        onChange={(next) => {
          setNaming(next === NEW);
          onChange(next.startsWith(FOLDER) ? next.slice(FOLDER.length) : '');
        }}
      />
      {naming && <TextField label={t.folderName} value={value} onChange={onChange} maxLength={MAP_LIMITS.folder} />}
    </>
  );
}
