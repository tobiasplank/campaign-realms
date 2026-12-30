/**
 * Putting documents into a folder (DM roles, plan
 * 20261221_plan_next_stage/07, phase 2). A folder is only a name on its
 * documents, so a new one starts with the documents chosen for it.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import ChoiceRow from './ChoiceRow';
import { PaperThumb } from './DocumentPaper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import type { OpenDocument } from '../../lib/documents';
import { DOCUMENT_LIMITS } from '../../lib/documents/document';

interface FolderDialogProps {
  /** Empty for a new folder: the documents are chosen here */
  chosen: readonly OpenDocument[];
  documents: readonly OpenDocument[];
  folders: readonly string[];
  dictionary: TranslationDictionary;
  busy: boolean;
  onSave: (documents: OpenDocument[], folder: string) => void;
  onClose: () => void;
}

export default function FolderDialog({ chosen, documents, folders, dictionary, busy, onSave, onClose }: FolderDialogProps) {
  const t = dictionary.documents;
  const f = t.folderDialog;
  const isNew = chosen.length === 0;
  const [name, setName] = useState(chosen[0]?.secret?.payload.folder ?? '');
  const [picked, setPicked] = useState<string[]>(chosen.map((document) => document.id));
  const save = () => onSave(isNew ? documents.filter((document) => picked.includes(document.id)) : [...chosen], name.trim());
  return (
    <Dialog
      open
      onClose={onClose}
      title={isNew ? f.newTitle : f.title}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {f.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={isNew && (!name.trim() || picked.length === 0)} onClick={save}>
            {f.submit}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label={f.name} value={name} onChange={setName} maxLength={DOCUMENT_LIMITS.folder} hint={isNew ? undefined : f.nameHint} />
        {!isNew && folders.length > 0 && (
          <div className="realm-surface realm-list-rule" role="radiogroup" aria-label={t.folders}>
            {folders.map((folder) => (
              <ChoiceRow key={folder} lead={<Icon name="folder" />} name={folder} chosen={folder === name.trim()} onChoose={() => setName(folder)} />
            ))}
          </div>
        )}
        {isNew && (
          <div className="space-y-1" role="group" aria-label={f.documents}>
            <p className="realm-field-label">{f.documents}</p>
            <div className="realm-surface realm-list-rule">
              {documents.map((document) => (
                <ChoiceRow
                  key={document.id}
                  several
                  lead={<PaperThumb document={document} />}
                  name={document.inside.state === 'open' ? document.inside.row.payload.title : t.kinds[document.payload.kind]}
                  chosen={picked.includes(document.id)}
                  onChoose={() => setPicked((now) => (now.includes(document.id) ? now.filter((id) => id !== document.id) : [...now, document.id]))}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
