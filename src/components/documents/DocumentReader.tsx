/**
 * An open document in front of the page (plan 20261221_plan_next_stage/07,
 * phase 2). A sealed one lies there as its envelope until the reader breaks
 * the seal; then it opens like every paper. "Plain text" shows the same
 * words without handwriting and stains; the Dungeon Master may turn it off
 * for a puzzle, except for single characters. What can be done with a paper
 * stands below it, said by the app (redesign, stage 8); a sealed one can be
 * passed on unopened.
 */
import { useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import PaperDialog from '../paper/LaterPaperDialog';
import { ActionRows } from './DocumentActions';
import { DocumentPassages, type DocumentNames } from './DocumentPassages';
import { DocumentInk, DocumentPlain, PageTurner } from './DocumentPaper';
import type { PaperActions } from './useHandover';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import { isWhole, type OpenDocument } from '../../lib/documents';
import { mayReadPlain, type DocumentSecretPayload, type DocumentTextPayload } from '../../lib/documents/document';
import type { OpenFragment } from '../../lib/textFragments';
import { formatMessage } from '../../lib/ui/format';

/** What an open paper needs; in a shop there is no document behind it (ShopPaperReader.tsx) */
type ReadableDocument = Pick<OpenDocument, 'id' | 'payload' | 'seal'> & {
  secret: { payload: Pick<DocumentSecretPayload, 'notes'> } | null;
  inside: { state: 'open'; row: { payload: DocumentTextPayload }; fragments: readonly OpenFragment[] } | { state: 'sealed' | 'unreadable' };
};

interface ReaderProps extends PaperActions {
  document: ReadableDocument | null;
  dictionary: TranslationDictionary;
  isDm: boolean;
  /** Characters of the reader in this campaign */
  ownCharacterIds: readonly string[];
  names: DocumentNames;
  /** Name of a user as the table knows them */
  personName: (userId: string) => string;
  busy: boolean;
  /** Who stands for it when its author deleted their account */
  former?: ReactNode;
  onBreak: () => void;
  onClose: () => void;
}

/** What the parts of one open paper share */
interface PartProps extends ReaderProps {
  document: ReadableDocument;
}

export default function DocumentReader(props: ReaderProps) {
  return props.document ? <Reader key={props.document.id} {...props} document={props.document} /> : null;
}

function Reader(props: PartProps) {
  const { document, dictionary, isDm, ownCharacterIds, onClose } = props;
  const t = dictionary.documents;
  const { inside, payload } = document;
  const [wantsPlain, setPlain] = useState(false);
  const text = inside.state === 'open' ? inside.row.payload : null;
  const plainAllowed = text !== null && mayReadPlain(text, ownCharacterIds, isDm);
  const plain = wantsPlain && plainAllowed;
  const name = text?.title ?? (payload.cover || t.kinds[payload.kind]);
  return (
    <PaperDialog
      open
      // Breaking the seal runs the opening of the paper below it
      id={`${document.id}:${inside.state}`}
      title={name}
      look={text ? payload.kind : 'sealed'}
      wear={text ? (payload.wear ?? null) : null}
      wax={payload.seal}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      below={
        inside.state === 'sealed' ? (
          <BelowSealed {...props} name={name} />
        ) : text ? (
          <BelowOpen {...props} name={name}>
            {plainAllowed ? (
              <Button variant="ghost" icon="type" aria-pressed={wantsPlain} onClick={() => setPlain(!wantsPlain)}>
                {wantsPlain ? t.plain.hide : t.plain.show}
              </Button>
            ) : (
              <Alert tone="warning" icon="eye-off" title={t.plain.lockedTitle}>
                {t.plain.locked}
              </Alert>
            )}
          </BelowOpen>
        ) : undefined
      }
    >
      {inside.state === 'open' ? (
        <Writing {...props} plain={plain} text={inside.row.payload} fragments={inside.fragments} />
      ) : inside.state === 'sealed' ? (
        <div className="realm-docs-envelope">
          <h2>{name}</h2>
        </div>
      ) : (
        <p>{t.unreadable}</p>
      )}
    </PaperDialog>
  );
}

function Writing({ document, dictionary, names, plain, text, fragments }: PartProps & { plain: boolean; text: DocumentTextPayload; fragments: readonly OpenFragment[] }) {
  const [page, setPage] = useState(0);
  const passages = useMemo(() => fragments.map(({ id, payload: { audience, text: words } }) => ({ id, audience, text: words })), [fragments]);
  // Fewer pages after a change by its writer
  const shown = Math.min(page, text.pages.length - 1);
  return (
    <div className="space-y-4">
      <DocumentPassages passages={passages} hints={text.veils} names={names} dictionary={dictionary}>
        {plain ? <DocumentPlain inside={text} dictionary={dictionary} /> : <DocumentInk outside={document.payload} inside={text} page={shown} broken={Boolean(document.seal && !isWhole(document.seal))} dictionary={dictionary} />}
      </DocumentPassages>
      {!plain && <PageTurner page={shown} count={text.pages.length} onTurn={setPage} dictionary={dictionary} />}
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return children ? <Alert icon="package">{children}</Alert> : null;
}

const CloseBelow = ({ dictionary, onClose }: Pick<ReaderProps, 'dictionary' | 'onClose'>) => (
  <Button variant="ghost" className="justify-self-center" onClick={onClose}>
    {dictionary.ui.close}
  </Button>
);

function BelowSealed({ name, dictionary, busy, onBreak, onClose, main, share, menu, ending, hint, origin, former }: PartProps & { name: string }) {
  const t = dictionary.documents;
  return (
    <>
      <p className="text-center">
        {origin && (
          <>
            {origin}
            <br />
          </>
        )}
        {t.seal.hint}
      </p>
      <Button variant="primary" className="justify-self-center" busy={busy} onClick={onBreak}>
        {t.seal.break}
      </Button>
      {former}
      <Hint>{hint}</Hint>
      <ActionRows name={name} dictionary={dictionary} busy={busy} main={main} share={share} menu={menu} ending={ending} />
      <CloseBelow dictionary={dictionary} onClose={onClose} />
    </>
  );
}

/** `children`: plain text, or why there is none */
function BelowOpen({ name, document, dictionary, isDm, personName, busy, onClose, main, share, menu, ending, hint, origin, former, children }: PartProps & { name: string; children: ReactNode }) {
  const t = dictionary.documents;
  const { seal, payload } = document;
  const notes = isDm ? document.secret?.payload.notes : undefined;
  // Wax a DM took off again is no broken seal
  const sealLine = !seal || !payload.seal ? null : isWhole(seal) ? t.seal.whole : seal.brokenBy ? formatMessage(t.seal.brokenBy, { name: personName(seal.brokenBy) }) : t.seal.broken;
  return (
    <>
      {(origin || sealLine) && <p className="text-center text-xs text-fg-secondary">{[origin, sealLine].filter(Boolean).join(' · ')}</p>}
      {children}
      {notes && (
        <p className="whitespace-pre-line wrap-anywhere">
          <b className="block">{t.state.dmOnly}</b>
          {notes}
        </p>
      )}
      {former}
      <Hint>{hint}</Hint>
      <ActionRows name={name} dictionary={dictionary} busy={busy} main={main} share={share} menu={menu} ending={ending} />
      <CloseBelow dictionary={dictionary} onClose={onClose} />
    </>
  );
}
