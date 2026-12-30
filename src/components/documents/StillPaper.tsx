/** A document as it looks open or sealed, lying in the page instead of a dialog: beside the list and in the editor (plan 20261230_plan_redesign_foundation.md) */
import { useState, type ReactNode } from 'react';
import { PaperContext } from '../paper/context';
import { PAPERS } from '../paper/papers';
import { DocumentInk, PageTurner } from './DocumentPaper';
import { DocumentPassages, type DocumentNames } from './DocumentPassages';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/documents';
import { isWhole, type OpenDocument } from '../../lib/documents';
import type { DocumentPayload } from '../../lib/documents/document';

interface StillPaperProps {
  outside: Pick<DocumentPayload, 'kind' | 'cover' | 'seal' | 'wear'>;
  sealed: boolean;
  dictionary: TranslationDictionary;
  /** What is written on the open one */
  children: ReactNode;
}

export default function StillPaper({ outside, sealed, dictionary, children }: StillPaperProps) {
  const { kind, cover, seal, wear } = outside;
  const Paper = PAPERS[sealed ? 'sealed' : kind];
  return (
    <PaperContext.Provider value={sealed ? null : kind}>
      <div className={`realm-paper realm-paper--still realm-paper--${sealed ? 'sealed' : kind}`}>
        <Paper close={null} wear={sealed ? null : wear} wax={seal}>
          {sealed ? (
            <div className="realm-docs-envelope">
              <h2>{cover || dictionary.documents.kinds[kind]}</h2>
            </div>
          ) : (
            children
          )}
        </Paper>
      </div>
    </PaperContext.Provider>
  );
}

/** A document of the campaign beside the list: its writing, or the envelope while the reader has not broken the seal */
export function StillDocument({ document, names, dictionary }: { document: OpenDocument; names: DocumentNames; dictionary: TranslationDictionary }) {
  const [page, setPage] = useState(0);
  const { inside, payload } = document;
  if (inside.state === 'unreadable') return <p className="text-sm text-fg-secondary">{dictionary.documents.unreadable}</p>;
  const text = inside.state === 'open' ? inside.row.payload : null;
  const shown = text ? Math.min(page, text.pages.length - 1) : 0;
  return (
    <StillPaper outside={payload} sealed={!text} dictionary={dictionary}>
      {text && inside.state === 'open' && (
        <div className="space-y-4">
          <DocumentPassages passages={inside.fragments.map(({ id, payload: { audience, text: words } }) => ({ id, audience, text: words }))} hints={text.veils} names={names} dictionary={dictionary}>
            <DocumentInk outside={payload} inside={text} page={shown} broken={Boolean(document.seal && !isWhole(document.seal))} dictionary={dictionary} />
          </DocumentPassages>
          <PageTurner page={shown} count={text.pages.length} onTurn={setPage} dictionary={dictionary} />
        </div>
      )}
    </StillPaper>
  );
}
