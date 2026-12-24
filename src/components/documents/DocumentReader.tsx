/**
 * An open document in front of the page (plan 20261221_plan_next_stage/07,
 * phase 2). A sealed one lies there as its envelope until the reader breaks
 * the seal; then it opens like every paper. "Plain text" shows the same
 * words without handwriting and stains; the Dungeon Master may turn it off
 * for a puzzle, except for single characters.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import { VeilProvider } from '../mentions/mentions';
import PaperButton, { PaperAsk, PaperMenu } from '../paper/PaperButton';
import PaperDialog from '../paper/PaperDialog';
import { DocumentInk, DocumentPlain, PageTurner } from './DocumentPaper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import '../../i18n/parts/documents';
import { isWhole, type OpenDocument } from '../../lib/documents';
import { mayReadPlain } from '../../lib/documents/document';
import type { VeilHints } from '../../lib/textFragments/fragment';
import { formatMessage } from '../../lib/ui/format';
import { audienceLabel } from '../../lib/wiki/audience';

export interface DocumentNames {
  parties: ReadonlyMap<string, string>;
  characters: ReadonlyMap<string, string>;
}

interface PassagesProps {
  passages: readonly { id: string; audience: string; text: string }[];
  hints: VeilHints | undefined;
  names: DocumentNames;
  dictionary: TranslationDictionary;
  children: ReactNode;
}

/** Hidden passages and veils for the writing inside */
export function DocumentPassages({ passages, hints, names, dictionary, children }: PassagesProps) {
  const scope = useMemo(
    () => ({
      passages: new Map(passages.map((passage) => [passage.id, passage.text])),
      hints,
      veilLabel: dictionary.secretPassages.veilLabel,
      secretTitle: (id: string) => {
        const passage = passages.find((entry) => entry.id === id);
        const { dmOnly, unknown } = dictionary.codex.audience;
        return passage && formatMessage(dictionary.secretPassages.onlyFor, { audience: audienceLabel(passage.audience, names, { dmOnly, unknown }) });
      },
    }),
    [passages, hints, names, dictionary],
  );
  return <VeilProvider value={scope}>{children}</VeilProvider>;
}

interface ReaderProps {
  document: OpenDocument | null;
  dictionary: TranslationDictionary;
  isDm: boolean;
  /** Characters of the reader in this campaign */
  ownCharacterIds: readonly string[];
  names: DocumentNames;
  /** Name of a user as the table knows them */
  personName: (userId: string) => string;
  busy: boolean;
  onBreak: () => void;
  onClose: () => void;
  /** Main action and menu of whoever may change it */
  main?: { label: string; icon: 'hand-coins' | 'pencil'; onSelect: () => void };
  menu: ActionMenuItem[];
  /** The question before it is deleted, and the deleting itself */
  deletion?: { question: string; run: () => void };
}

export default function DocumentReader(props: ReaderProps) {
  const { document, dictionary, onClose } = props;
  const sealed = document?.inside.state === 'sealed';
  const open = document?.inside.state === 'open';
  const title = open && document.inside.state === 'open' ? document.inside.row.payload.title : document ? document.payload.cover || dictionary.documents.kinds[document.payload.kind] : '';
  return (
    <PaperDialog
      open={document !== null}
      // Breaking the seal runs the opening of the paper below it
      id={document ? `${document.id}:${document.inside.state}` : null}
      title={title}
      look={!document || !open ? 'sealed' : document.payload.kind}
      wear={open ? (document?.payload.wear ?? null) : null}
      wax={document?.payload.seal}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
    >
      {document && (sealed ? <Sealed {...props} document={document} /> : open ? <Writing key={document.id} {...props} document={document} /> : <p>{dictionary.documents.unreadable}</p>)}
    </PaperDialog>
  );
}

function Sealed({ document, dictionary, busy, onBreak }: ReaderProps & { document: OpenDocument }) {
  const t = dictionary.documents;
  const { cover, kind } = document.payload;
  return (
    <div className="space-y-4">
      <h2>{cover || t.kinds[kind]}</h2>
      <Button variant="primary" icon="mail" busy={busy} onClick={onBreak}>
        {t.seal.break}
      </Button>
      <p className="realm-paper__sealhint">{t.seal.hint}</p>
    </div>
  );
}

function Writing({ document, dictionary, isDm, ownCharacterIds, names, personName, busy, main, menu, deletion }: ReaderProps & { document: OpenDocument }) {
  const t = dictionary.documents;
  const [page, setPage] = useState(0);
  const [plain, setPlain] = useState(false);
  const [asking, setAsking] = useState(false);
  const { inside, seal, payload } = document;
  const fragments = inside.state === 'open' ? inside.fragments : null;
  const passages = useMemo(() => (fragments ?? []).map(({ id, payload: { audience, text } }) => ({ id, audience, text })), [fragments]);
  if (inside.state !== 'open') return null;
  const text = inside.row.payload;
  const plainAllowed = mayReadPlain(text, ownCharacterIds, isDm);
  // Fewer pages after a change by its writer
  const shown = Math.min(page, text.pages.length - 1);
  const notes = document.secret?.payload.notes;
  const sealLine = !seal ? null : isWhole(seal) ? t.seal.whole : seal.brokenBy ? formatMessage(t.seal.brokenBy, { name: personName(seal.brokenBy) }) : t.seal.broken;
  const items: ActionMenuItem[] = [...menu, ...(deletion ? [{ id: 'delete', label: t.actions.delete, icon: 'trash' as const, tone: 'danger' as const, separated: menu.length > 0, onSelect: () => setAsking(true) }] : [])];
  return (
    <div className="space-y-4">
      <DocumentPassages passages={passages} hints={text.veils} names={names} dictionary={dictionary}>
        {plain && plainAllowed ? <DocumentPlain inside={text} dictionary={dictionary} /> : <DocumentInk outside={payload} inside={text} page={shown} dictionary={dictionary} />}
      </DocumentPassages>
      {!(plain && plainAllowed) && <PageTurner page={shown} count={text.pages.length} onTurn={setPage} dictionary={dictionary} />}
      <div className="space-y-3">
        {sealLine && <p className="realm-paper-note">{sealLine}</p>}
        {!plainAllowed && <p className="realm-paper-note">{t.plain.locked}</p>}
        {isDm && notes && (
          <p className="realm-paper-note whitespace-pre-line">
            <b>{t.state.dmOnly}</b>
            <br />
            {notes}
          </p>
        )}
        {asking && deletion ? (
          <PaperAsk danger question={deletion.question} confirm={t.actions.delete} cancel={t.giveDialog.cancel} icon="trash" busy={busy} onConfirm={deletion.run} onCancel={() => setAsking(false)} />
        ) : (
          <div className="realm-paper__acts">
            {main && (
              <PaperButton look="main" icon={main.icon} disabled={busy} onClick={main.onSelect}>
                {main.label}
              </PaperButton>
            )}
            {plainAllowed && (
              <PaperButton icon="type" aria-pressed={plain} onClick={() => setPlain(!plain)}>
                {plain ? t.plain.hide : t.plain.show}
              </PaperButton>
            )}
            {items.length > 0 && <PaperMenu label={formatMessage(t.actions.more, { name: text.title })} items={items} disabled={busy} />}
          </div>
        )}
      </div>
    </div>
  );
}
