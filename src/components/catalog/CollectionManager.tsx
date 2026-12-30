/**
 * Own collections of the catalog: create, rename, delete. Collections hold
 * lineage ids and live in the encrypted index only.
 */
import { useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import Dialog from '../base/Dialog';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import { addCollection, removeCollection, renameCollection, type CatalogIndex } from '../../lib/catalog/model';

interface CollectionManagerProps {
  dictionary: TranslationDictionary;
  index: CatalogIndex;
  changeIndex: (change: (value: CatalogIndex) => CatalogIndex) => void;
  onClose: () => void;
}

export default function CollectionManager({ dictionary, index, changeIndex, onClose }: CollectionManagerProps) {
  const t = dictionary.catalog.collections;
  const [name, setName] = useState('');
  const { ask, bar } = useConfirmation(t.cancel);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  const create = () => {
    if (!name.trim()) return;
    changeIndex((value) => addCollection(value, crypto.randomUUID(), name));
    setName('');
  };

  return (
    <Dialog open size="sm" title={t.heading} description={dictionary.catalog.heading} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-5">
        <p className="text-xs text-fg-secondary">{t.intro}</p>
        {index.collections.length > 0 && (
          <ul className="realm-surface realm-list-rule px-4">
            {index.collections.map((collection) => (
              <li key={collection.id} className="py-2.5">
                {editing?.id === collection.id ? (
                  <form
                    className="space-y-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      changeIndex((value) => renameCollection(value, collection.id, editing.name));
                      setEditing(null);
                    }}
                  >
                    <TextField label={t.renameLabel} value={editing.name} onChange={(value) => setEditing({ id: collection.id, name: value })} maxLength={100} />
                    <div className="flex flex-wrap gap-x-4">
                      <Button type="submit" size="sm" disabled={!editing.name.trim()}>
                        {t.save}
                      </Button>
                      <Button size="sm" onClick={() => setEditing(null)}>
                        {t.cancel}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-serif text-lg font-semibold leading-tight">{collection.name}</p>
                      <p className="text-2xs text-fg-secondary">{formatMessage(t.entries, { count: collection.lineages.length })}</p>
                    </div>
                    <ActionMenu
                      label={formatMessage(t.actionsFor, { name: collection.name })}
                      items={[
                        { id: 'rename', label: t.rename, icon: 'pencil', onSelect: () => setEditing({ id: collection.id, name: collection.name }) },
                        { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => ask({ key: collection.id, text: formatMessage(t.deleteQuestion, { name: collection.name }), label: t.delete, run: async () => changeIndex((value) => removeCollection(value, collection.id)) }) },
                      ]}
                    />
                  </div>
                )}
                {bar(collection.id)}
              </li>
            ))}
          </ul>
        )}
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <TextField label={t.nameLabel} value={name} onChange={setName} maxLength={100} />
          <Button type="submit" variant="primary" className="mx-auto w-full max-w-80" disabled={!name.trim()}>
            {t.create}
          </Button>
        </form>
      </div>
    </Dialog>
  );
}
