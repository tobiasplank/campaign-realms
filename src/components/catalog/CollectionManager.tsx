/**
 * Own collections of the catalog: create, rename, delete. Collections hold
 * lineage ids and live in the encrypted index only.
 */
import { useState } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import { addCollection, removeCollection, renameCollection, type CatalogIndex } from '../../lib/catalog/model';

interface CollectionManagerProps {
  dictionary: TranslationDictionary;
  index: CatalogIndex;
  changeIndex: (change: (value: CatalogIndex) => CatalogIndex) => void;
}

export default function CollectionManager({ dictionary, index, changeIndex }: CollectionManagerProps) {
  const t = dictionary.catalog.collections;
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const create = () => {
    if (!name.trim()) return;
    changeIndex((value) => addCollection(value, crypto.randomUUID(), name));
    setName('');
  };

  return (
    <details className="rounded-xl border border-line-subtle realm-surface px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-heading">
        {t.heading} ({index.collections.length})
      </summary>
      <div className="mt-3 space-y-4">
        <p className="text-xs text-fg-muted">{t.intro}</p>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <TextField label={t.nameLabel} value={name} onChange={setName} maxLength={100} className="min-w-56 flex-1" />
          <Button type="submit" size="sm" icon="plus" disabled={!name.trim()}>
            {t.create}
          </Button>
        </form>
        {index.collections.length === 0 ? (
          <p className="text-2xs text-fg-muted">{t.empty}</p>
        ) : (
          <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle">
            {index.collections.map((collection) => (
              <li key={collection.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                {editing?.id === collection.id ? (
                  <form
                    className="flex flex-1 flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      changeIndex((value) => renameCollection(value, collection.id, editing.name));
                      setEditing(null);
                    }}
                  >
                    <TextField label={t.renameLabel} value={editing.name} onChange={(value) => setEditing({ id: collection.id, name: value })} maxLength={100} className="min-w-48 flex-1" />
                    <Button type="submit" size="sm" icon="save" disabled={!editing.name.trim()}>
                      {t.save}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      {t.cancel}
                    </Button>
                  </form>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 text-sm text-fg">{collection.name}</span>
                    <span className="text-2xs text-fg-muted">{formatMessage(t.entries, { count: collection.lineages.length })}</span>
                    <Button type="button" size="sm" variant="ghost" icon="pencil" onClick={() => setEditing({ id: collection.id, name: collection.name })}>
                      {t.rename}
                    </Button>
                    <ConfirmButton size="sm" variant="ghost" icon="trash" confirmLabel={t.deleteConfirm} onConfirm={() => changeIndex((value) => removeCollection(value, collection.id))}>
                      {t.delete}
                    </ConfirmButton>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {index.collections.length > 0 && <p className="text-2xs text-fg-faint">{t.deleteHint}</p>}
      </div>
    </details>
  );
}
