/**
 * Own collections of the catalog: create, rename, delete. Collections hold
 * lineage ids and live in the encrypted index only.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import Dialog from '../base/Dialog';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import { formatMessage } from '../../lib/ui/format';
import { addCollection, removeCollection, renameCollection, type CatalogCollection, type CatalogIndex } from '../../lib/catalog/model';

interface CollectionManagerProps {
  dictionary: TranslationDictionary;
  index: CatalogIndex;
  changeIndex: (change: (value: CatalogIndex) => CatalogIndex) => void;
  /** That the last change was not saved, and the way to try again */
  notice?: ReactNode;
  onClose: () => void;
}

export default function CollectionManager({ dictionary, index, changeIndex, notice, onClose }: CollectionManagerProps) {
  const t = dictionary.catalog.collections;
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<CatalogCollection | null>(null);
  const entries = (count: number) => formatMessage(count === 0 ? t.entries.none : count === 1 ? t.entries.one : t.entries.several, { count });

  return (
    <>
      <Dialog open size="sm" title={editing ? t.rename : t.heading} description={dictionary.catalog.pageTitle} closeLabel={dictionary.ui.close} onClose={onClose}>
        {notice && <div className="mb-5">{notice}</div>}
        {editing ? (
          <form
            className="space-y-5 pb-2"
            onSubmit={(event) => {
              event.preventDefault();
              changeIndex((value) => renameCollection(value, editing.id, editing.name));
              setEditing(null);
            }}
          >
            <TextField label={t.renameLabel} value={editing.name} onChange={(value) => setEditing({ ...editing, name: value })} maxLength={100} />
            <div className="flex flex-col items-center gap-1">
              <Button type="submit" variant="primary" className="w-full max-w-80" disabled={!editing.name.trim()}>
                {t.save}
              </Button>
              <Button variant="ghost" onClick={() => setEditing(null)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-5 pb-2">
            <p className="text-sm text-fg-secondary">{t.intro}</p>
            {index.collections.length === 0 ? (
              <p className="text-sm text-fg">{t.empty}</p>
            ) : (
              <ul className="realm-surface realm-list-rule px-4">
                {index.collections.map((collection) => (
                  <li key={collection.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-serif text-lg font-semibold leading-snug text-heading">{collection.name}</span>
                      <span className="block text-2xs text-fg-secondary">{entries(collection.lineages.length)}</span>
                    </span>
                    <ActionMenu
                      label={formatMessage(t.actions, { name: collection.name })}
                      items={[
                        { id: 'rename', label: t.rename, icon: 'pencil', onSelect: () => setEditing({ id: collection.id, name: collection.name }) },
                        { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => setRemoving(collection) },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            )}
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                if (!name.trim()) return;
                changeIndex((value) => addCollection(value, crypto.randomUUID(), name));
                setName('');
              }}
            >
              <TextField label={t.nameLabel} value={name} onChange={setName} maxLength={100} />
              <div className="flex justify-center">
                <Button type="submit" variant="primary" className="w-full max-w-80" disabled={!name.trim()}>
                  {t.create}
                </Button>
              </div>
            </form>
          </div>
        )}
      </Dialog>
      {/* Beside the dialog, not in it: closing this one would close both */}
      <ConfirmDialog
        open={removing !== null}
        title={removing ? formatMessage(t.deleteTitle, { name: removing.name }) : ''}
        keepLabel={t.keep}
        label={t.delete}
        closeLabel={dictionary.ui.close}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) changeIndex((value) => removeCollection(value, removing.id));
          setRemoving(null);
        }}
      >
        {t.deleteHint}
      </ConfirmDialog>
    </>
  );
}
