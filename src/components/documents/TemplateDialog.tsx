/** The first step of a new document: an empty paper of some kind, or a template, ready-made or of the campaign (plan 20261221_plan_next_stage/07, phase 2) */
import Dialog from '../base/Dialog';
import { KindThumb } from './DocumentPaper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import type { PaperLook } from '../../lib/campaign/paperLook';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { OpenDocument } from '../../lib/documents';
import { DOCUMENT_KINDS } from '../../lib/documents/document';
import { BUILT_IN_IDS, BUILT_IN_TEMPLATES, builtInDraft, copyDraft, draftOf, emptyDraft, type DocumentDraft } from '../../lib/documents/draft';

interface TemplateDialogProps {
  templates: readonly OpenDocument[];
  /** Whether the reader may put pictures on papers */
  pictures: boolean;
  dictionary: TranslationDictionary;
  onPick: (draft: DocumentDraft) => void;
  onClose: () => void;
}

interface Start {
  id: string;
  name: string;
  look: PaperLook;
  /** A template bears its name in the writing of its kind */
  titled?: boolean;
  pick: () => void;
}

function Starts({ label, entries }: { label: string; entries: readonly Start[] }) {
  if (entries.length === 0) return null;
  return (
    <section className="space-y-3" aria-label={label}>
      <h3 className="realm-docs-heading">{label}</h3>
      <div className="realm-docs-starts">
        {entries.map(({ id, name, look, titled, pick }) => (
          <button key={id} type="button" className="realm-docs-start" onClick={pick}>
            <KindThumb look={look} title={titled ? name : undefined} />
            <span className="wrap-anywhere">{name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export default function TemplateDialog({ templates, pictures, dictionary, onPick, onClose }: TemplateDialogProps) {
  const t = dictionary.documents;
  const own = templates.flatMap((document) => {
    const draft = draftOf(document);
    return draft ? [{ id: document.id, name: draft.inside.title, look: { kind: draft.outside.kind, cover: '', seal: draft.outside.seal }, titled: true, pick: () => onPick(copyDraft(draft, uuidV7)) }] : [];
  });
  const builtIn = BUILT_IN_IDS.map((id) => ({ id, name: t.builtIn[id].name, look: { kind: BUILT_IN_TEMPLATES[id].kind, cover: '' }, titled: true, pick: () => onPick(builtInDraft(id, t.builtIn[id])) }));
  const blank = DOCUMENT_KINDS.filter((kind) => pictures || kind !== 'picture').map((kind) => ({ id: kind, name: t.kinds[kind], look: { kind, cover: '' }, pick: () => onPick(emptyDraft(kind)) }));
  return (
    <Dialog open onClose={onClose} title={t.templateDialog.title} description={t.templateDialog.description} closeLabel={dictionary.ui.close} size="lg">
      <div className="space-y-6">
        <Starts label={t.templateDialog.blank} entries={blank} />
        <Starts label={t.templateDialog.own} entries={own} />
        <Starts label={t.templateDialog.builtIn} entries={builtIn} />
      </div>
    </Dialog>
  );
}
