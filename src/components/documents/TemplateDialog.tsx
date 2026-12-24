/** Starting a document from a template: the ready-made ones and those of the campaign (plan 20261221_plan_next_stage/07, phase 2) */
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import { KIND_ICONS } from './DocumentPaper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import type { OpenDocument } from '../../lib/documents';
import type { DocumentKind } from '../../lib/documents/document';
import { BUILT_IN_IDS, BUILT_IN_TEMPLATES, builtInDraft, copyDraft, draftOf, type DocumentDraft } from '../../lib/documents/draft';

interface TemplateDialogProps {
  templates: readonly OpenDocument[];
  dictionary: TranslationDictionary;
  onPick: (draft: DocumentDraft) => void;
  onClose: () => void;
}

export default function TemplateDialog({ templates, dictionary, onPick, onClose }: TemplateDialogProps) {
  const t = dictionary.documents;
  const own = templates.flatMap((document) => {
    const draft = draftOf(document);
    return draft ? [{ id: document.id, name: draft.inside.title, kind: draft.outside.kind, pick: () => onPick(copyDraft(draft, uuidV7)) }] : [];
  });
  const builtIn = BUILT_IN_IDS.map((id) => ({ id, name: t.builtIn[id].name, kind: BUILT_IN_TEMPLATES[id].kind, pick: () => onPick(builtInDraft(id, t.builtIn[id])) }));
  const group = (label: string, entries: { id: string; name: string; kind: DocumentKind; pick: () => void }[]) =>
    entries.length > 0 && (
      <section className="space-y-2" aria-label={label}>
        <h3 className="text-sm font-semibold text-heading">{label}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {entries.map((entry) => (
            <button key={entry.id} type="button" onClick={entry.pick} className="flex items-center gap-3 rounded-lg border border-line-subtle bg-surface p-3 text-left hover:border-line-strong hover:bg-surface-hover">
              <Icon name={KIND_ICONS[entry.kind]} className="shrink-0 text-accent" />
              <span className="min-w-0">
                <span className="block text-sm font-medium wrap-anywhere text-fg">{entry.name}</span>
                <span className="block text-2xs text-fg-muted">{t.kinds[entry.kind]}</span>
              </span>
            </button>
          ))}
        </div>
      </section>
    );
  return (
    <Dialog open onClose={onClose} title={t.templateDialog.title} description={t.templateDialog.description} closeLabel={dictionary.ui.close} size="lg">
      <div className="space-y-5">
        {group(t.templateDialog.own, own)}
        {group(t.templateDialog.builtIn, builtIn)}
      </div>
    </Dialog>
  );
}
