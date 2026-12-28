/**
 * An open document in front of the page (plan 20261221_plan_next_stage/07,
 * phase 2). A sealed one lies there as its envelope until the reader breaks
 * the seal; then it opens like every paper. "Plain text" shows the same
 * words without handwriting and stains; the Dungeon Master may turn it off
 * for a puzzle, except for single characters. A sealed one can be passed on
 * unopened, so its actions stand on the envelope too.
 */
import { useMemo, useState, type ReactNode } from 'react';
import type { ActionMenuItem } from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import PaperButton, { PaperAsk, PaperMenu } from '../paper/PaperButton';
import PaperDialog from '../paper/LaterPaperDialog';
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
  onBreak: () => void;
  onClose: () => void;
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

/** What comes first on an envelope, the main action, plain text, the menu, and the question before a paper is gone */
function Actions({ name, dictionary, busy, main, share, menu, ending, hint, first, children }: Pick<ReaderProps, 'dictionary' | 'busy' | 'main' | 'share' | 'menu' | 'ending' | 'hint'> & { name: string; first?: ReactNode; children?: ReactNode }) {
  const t = dictionary.documents;
  const [asking, setAsking] = useState(false);
  const items: ActionMenuItem[] = [...menu, ...(ending ? [{ id: ending.id, label: ending.label, icon: ending.icon, tone: 'danger' as const, separated: menu.length > 0, onSelect: () => setAsking(true) }] : [])];
  if (asking && ending) return <PaperAsk danger question={ending.question} confirm={ending.label} cancel={t.giveDialog.cancel} icon={ending.icon} busy={busy} onConfirm={() => void ending.run()} onCancel={() => setAsking(false)} />;
  return (
    <>
      {hint && (
        <p className="realm-docs-hint">
          <Icon name="package" />
          <span>{hint}</span>
        </p>
      )}
      <div className="realm-paper__acts">
        {first}
        {main && (
          <PaperButton look={first || main.quiet ? 'second' : 'main'} icon={main.icon} disabled={busy} onClick={main.onSelect}>
            {main.label}
          </PaperButton>
        )}
        {share && (
          <PaperButton icon="users" disabled={busy} onClick={share.onSelect}>
            {share.label}
          </PaperButton>
        )}
        {children}
        {items.length > 0 && <PaperMenu label={formatMessage(t.actions.more, { name })} items={items} disabled={busy} round />}
      </div>
    </>
  );
}

function Sealed({ document, dictionary, busy, onBreak, ...actions }: ReaderProps & { document: ReadableDocument }) {
  const t = dictionary.documents;
  const { cover, kind } = document.payload;
  return (
    <div className="realm-docs-envelope">
      <h2>{cover || t.kinds[kind]}</h2>
      <Actions
        {...actions}
        name={cover || t.kinds[kind]}
        dictionary={dictionary}
        busy={busy}
        first={
          <Button variant="primary" size="sm" icon="mail" busy={busy} onClick={onBreak}>
            {t.seal.break}
          </Button>
        }
      />
      <p className="realm-paper__sealhint">{actions.origin ? `${actions.origin} · ${t.seal.hint}` : t.seal.hint}</p>
    </div>
  );
}

function Writing({ document, dictionary, isDm, ownCharacterIds, names, personName, busy, main, share, menu, ending, hint, origin }: ReaderProps & { document: ReadableDocument }) {
  const t = dictionary.documents;
  const [page, setPage] = useState(0);
  const [plain, setPlain] = useState(false);
  const { inside, seal, payload } = document;
  const fragments = inside.state === 'open' ? inside.fragments : null;
  const passages = useMemo(() => (fragments ?? []).map(({ id, payload: { audience, text } }) => ({ id, audience, text })), [fragments]);
  if (inside.state !== 'open') return null;
  const text = inside.row.payload;
  const plainAllowed = mayReadPlain(text, ownCharacterIds, isDm);
  // Fewer pages after a change by its writer
  const shown = Math.min(page, text.pages.length - 1);
  const notes = document.secret?.payload.notes;
  // Wax a DM took off again is no broken seal
  const sealLine = !seal || !payload.seal ? null : isWhole(seal) ? t.seal.whole : seal.brokenBy ? formatMessage(t.seal.brokenBy, { name: personName(seal.brokenBy) }) : t.seal.broken;
  return (
    <div className="space-y-4">
      <DocumentPassages passages={passages} hints={text.veils} names={names} dictionary={dictionary}>
        {plain && plainAllowed ? <DocumentPlain inside={text} dictionary={dictionary} /> : <DocumentInk outside={payload} inside={text} page={shown} dictionary={dictionary} />}
      </DocumentPassages>
      {!(plain && plainAllowed) && <PageTurner page={shown} count={text.pages.length} onTurn={setPage} dictionary={dictionary} />}
      <div className="space-y-3">
        {origin && <p className="realm-paper-note">{origin}</p>}
        {sealLine && <p className="realm-paper-note">{sealLine}</p>}
        {!plainAllowed && <p className="realm-paper-note">{t.plain.locked}</p>}
        {isDm && notes && (
          <p className="realm-paper-note whitespace-pre-line">
            <b>{t.state.dmOnly}</b>
            <br />
            {notes}
          </p>
        )}
        <Actions name={text.title} dictionary={dictionary} busy={busy} main={main} share={share} menu={menu} ending={ending} hint={hint}>
          {plainAllowed && (
            <PaperButton icon="type" aria-pressed={plain} onClick={() => setPlain(!plain)}>
              {plain ? t.plain.hide : t.plain.show}
            </PaperButton>
          )}
        </Actions>
      </div>
    </div>
  );
}
