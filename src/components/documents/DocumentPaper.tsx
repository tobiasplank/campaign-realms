/**
 * How a document looks (plan 20261221_plan_next_stage/07, phase 2): small on
 * the cloth, and what is written on it once it lies open. The first five
 * kinds are the papers of quests. The dialog around an open one is
 * `PaperDialog`; the editor shows the same writing as a preview.
 */
import type { ReactNode } from 'react';
import WaxSeal, { type WaxColor } from '../base/WaxSeal';
import Icon from '../base/Icon';
import HardWriting from './HardWriting';
import OutsidePaper from './OutsidePaper';
import { MentionText } from '../mentions/mentions';
import QuestPaperView, { paperHash, useQuestImage, type PaperLabels } from '../quests/QuestPaper';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/documents';
import '../../i18n/parts/quests';
import type { DocumentImage, DocumentKind, DocumentPayload, DocumentTextPayload } from '../../lib/documents/document';
import { isWhole, type OpenDocument } from '../../lib/documents';
import { plainPage } from '../../lib/documents/view';
import type { PaperLook } from '../../lib/campaign/paperLook';
import type { QuestPaper } from '../../lib/quests/quest';
import { passagesOf } from '../../lib/textFragments';
import { formatMessage } from '../../lib/ui/format';

type Dictionary = TranslationDictionary;

const asQuestPaper = (kind: DocumentKind): QuestPaper | null => (kind === 'deed' || kind === 'page' || kind === 'receipt' || kind === 'picture' ? null : kind);
const pictureOf = (image: DocumentImage | undefined) => (image ? { source: 'upload' as const, ...image } : null);

interface SmallProps {
  id: string;
  outside: Pick<DocumentPayload, 'kind' | 'cover' | 'seal'>;
  /** What the reader can read; null for a sealed document or one that can't be opened yet */
  inside: Pick<DocumentTextPayload, 'title' | 'sign' | 'lines' | 'sum' | 'image'> | null;
  /** Beginning of the text in plain words */
  excerpt: string;
  isNew: boolean;
  dictionary: Dictionary;
  onOpen: () => void;
}

export function SmallDocument({ id, outside, inside, excerpt, isNew, dictionary, onOpen }: SmallProps) {
  const t = dictionary.documents;
  const b = dictionary.quests.boards;
  const { kind, seal } = outside;
  const badge = isNew ? { label: t.isNew, tone: 'new' as const } : null;
  const labels: PaperLabels = { wanted: b.wanted, wantedSub: b.wantedSub, endings: dictionary.quests.statuses, sealedText: t.kinds[kind] };
  const paper = asQuestPaper(kind);
  if (!inside) {
    // Never its title: that stands inside
    const written = outside.cover || t.kinds[kind];
    const name = formatMessage(t.sealedName, { kind: written });
    return <QuestPaperView id={id} content={{ paper: 'letter', state: 'sealed', kicker: '', title: name, body: '', written, badge, wax: seal }} labels={labels} lying label={isNew ? `${name}, ${t.isNew}` : name} onOpen={onOpen} />;
  }
  const label = isNew ? `${inside.title}, ${t.isNew}` : inside.title;
  if (paper) return <QuestPaperView id={id} content={{ paper, state: 'open', kicker: '', title: inside.title, body: excerpt, sign: inside.sign, image: pictureOf(inside.image), badge, wax: seal ?? null }} labels={labels} lying label={label} onOpen={onOpen} />;
  return (
    <button type="button" className={`realm-qp realm-qp--${kind} realm-qp--lying`} style={{ '--qp-r': `${((paperHash(id) % 9) - 4) * 0.75}deg` } as React.CSSProperties} onClick={onOpen} aria-label={label}>
      {badge && <span className="realm-qp__badge">{badge.label}</span>}
      <div className="realm-qp__sheet">
        {kind === 'picture' && <SmallPicture image={inside.image} />}
        <div className="realm-qp__title">{inside.title}</div>
        {kind === 'receipt' ? <Lines lines={(inside.lines ?? []).slice(0, 3)} sum={inside.sum} dictionary={dictionary} /> : kind !== 'picture' && excerpt && <p className="realm-qp__body">{excerpt}</p>}
        {kind === 'deed' && seal && (
          <span className="realm-qp__seal">
            <WaxSeal color={seal} />
          </span>
        )}
      </div>
    </button>
  );
}

const EXCERPT = 90;
const excerptOf = (text: string) => (text.length > EXCERPT ? `${text.slice(0, EXCERPT).trimEnd()} …` : text);

interface LyingProps extends Pick<SmallProps, 'isNew' | 'dictionary' | 'onOpen'> {
  document: OpenDocument;
  nameOf: (ref: string) => string;
}

/** A document of the campaign as a small paper: on the cloth and on the character sheet */
export function LyingDocument({ document, nameOf, ...rest }: LyingProps) {
  const inside = document.inside.state === 'open' ? document.inside : null;
  return (
    <div className="contents" data-document={document.id}>
      <SmallDocument
        id={document.id}
        outside={document.payload}
        inside={inside?.row.payload ?? null}
        // A puzzle stands in clear letters nowhere
        excerpt={inside && !inside.row.payload.puzzle ? excerptOf(plainPage(inside.row.payload.pages[0], passagesOf(inside.fragments), nameOf)) : ''}
        {...rest}
      />
    </div>
  );
}

/** A paper so small that only its kind shows, before its name in a list */
export function PaperThumb({ document }: { document: Pick<OpenDocument, 'payload' | 'seal'> }) {
  const { kind, cover, seal } = document.payload;
  return <KindThumb look={{ kind, cover, seal, ...(seal && isWhole(document.seal) ? { sealed: true } : {}) }} />;
}

/** `title`: written on it, for templates */
export function KindThumb({ look, title }: { look: PaperLook; title?: string }) {
  return (
    <span className="realm-docs-thumb" aria-hidden="true">
      <OutsidePaper look={look} title={title} />
    </span>
  );
}

function SmallPicture({ image }: { image: DocumentImage | undefined }) {
  const url = useQuestImage(pictureOf(image));
  return <div className={`realm-qp__img ${image?.ink ? 'realm-qp__img--ink' : ''}`}>{url && <img src={url} alt="" />}</div>;
}

function Lines({ lines, sum, dictionary }: { lines: NonNullable<DocumentTextPayload['lines']>; sum: string | undefined; dictionary: Dictionary }) {
  return (
    <div>
      {lines.map((line, index) => (
        <p key={index} className="realm-receipt-row">
          <span>{line.text}</span>
          <b>{line.amount}</b>
        </p>
      ))}
      {sum && (
        <p className="realm-receipt-row realm-receipt-sum">
          <span>{dictionary.documents.sum}</span>
          <b>{sum}</b>
        </p>
      )}
    </div>
  );
}

function Picture({ image }: { image: DocumentImage }) {
  const url = useQuestImage(pictureOf(image));
  if (!url) return null;
  return (
    <figure className={`realm-paper__img ${image.ink ? 'realm-paper__img--ink' : ''}`}>
      <img src={url} alt="" />
    </figure>
  );
}

type Writing = Omit<DocumentTextPayload, 'v' | 'documentId' | 'ai'>;

interface WritingProps {
  outside: Pick<DocumentPayload, 'kind' | 'seal'>;
  inside: Writing;
  page: number;
  /** Its seal was broken: a piece of the wax still sticks to it */
  broken?: boolean;
  dictionary: Dictionary;
}

function BrokenSeal({ color }: { color: WaxColor }) {
  return (
    <span className="realm-docs-fragment" aria-hidden="true">
      <WaxSeal color={color} />
    </span>
  );
}

/** The writing of one page as ink on its paper. The caller provides mentions and passages. */
export function DocumentInk({ outside, inside, page, broken = false, dictionary }: WritingProps) {
  const t = dictionary.documents;
  const { kind, seal } = outside;
  const first = page === 0;
  const last = page >= inside.pages.length - 1;
  const text = inside.pages[page] ?? '';
  const classes = ['space-y-3', !first && 'realm-paper-later', inside.hand && `realm-hand--${inside.hand}`, inside.ink && `realm-ink--${inside.ink}`, inside.puzzle && 'realm-ink-hard'].filter(Boolean).join(' ');
  const picture = first && inside.image && <Picture image={inside.image} />;
  return (
    <div className={classes}>
      {first && kind === 'picture' && picture}
      {first && (
        <header className="realm-paper__head">
          {kind === 'wanted' && (
            <>
              <p className="realm-paper__headline">{dictionary.quests.boards.wanted}</p>
              <p className="realm-paper__kicker">{dictionary.quests.boards.wantedSub}</p>
              {picture}
            </>
          )}
          <h2>{inside.title}</h2>
          {kind !== 'wanted' && kind !== 'picture' && picture}
        </header>
      )}
      {text &&
        (inside.puzzle ? <HardWriting text={text} /> : <MentionText text={text} className="realm-paper__text" />)}
      {last && inside.lines && <Lines lines={inside.lines} sum={inside.sum} dictionary={dictionary} />}
      {last && inside.sign && <p className="realm-paper__sign">{inside.sign}</p>}
      {last && inside.signatures && (
        <div className="realm-paper-signs">
          {inside.signatures.map((entry, index) => (
            <div key={index}>
              <b>{entry.name}</b>
              <span>{entry.role}</span>
            </div>
          ))}
        </div>
      )}
      {last && seal && broken && <BrokenSeal color={seal} />}
      {last && seal && !broken && (kind === 'deed' || kind === 'charter') && (
        <div className="flex justify-center" aria-hidden="true">
          <span className="w-16">
            <WaxSeal color={seal} />
          </span>
        </div>
      )}
      {last && inside.copy && <p className="realm-paper-note">{t.copyMark}</p>}
    </div>
  );
}

/** Everything in plain letters: all pages at once, no handwriting, no stains */
export function DocumentPlain({ inside, dictionary }: { inside: Writing; dictionary: Dictionary }) {
  return (
    <div className="realm-paper-plain space-y-3">
      <h2>{inside.title}</h2>
      {inside.pages.map((page, index) => page && <MentionText key={index} text={page} />)}
      {inside.lines && (
        <ul>
          {inside.lines.map((line, index) => (
            <li key={index}>{[line.text, line.amount].filter(Boolean).join(': ')}</li>
          ))}
          {inside.sum && <li>{`${dictionary.documents.sum}: ${inside.sum}`}</li>}
        </ul>
      )}
      {inside.sign && <p>{inside.sign}</p>}
      {inside.signatures && (
        <ul>
          {inside.signatures.map((entry, index) => (
            <li key={index}>{[entry.role, entry.name].filter(Boolean).join(': ')}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Turning the pages; nothing for a single one */
export function PageTurner({ page, count, onTurn, dictionary }: { page: number; count: number; onTurn: (page: number) => void; dictionary: Dictionary }): ReactNode {
  const t = dictionary.documents;
  if (count < 2) return null;
  return (
    <div className="realm-paper-turn">
      <button type="button" className="realm-paper__round" aria-label={t.previousPage} disabled={page === 0} onClick={() => onTurn(page - 1)}>
        <Icon name="chevron-left" />
      </button>
      <span aria-live="polite">{formatMessage(t.pageOf, { page: page + 1, count })}</span>
      <button type="button" className="realm-paper__round" aria-label={t.nextPage} disabled={page >= count - 1} onClick={() => onTurn(page + 1)}>
        <Icon name="chevron-right" />
      </button>
    </div>
  );
}
