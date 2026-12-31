/**
 * One quest as a paper on a board or on the quest bag (plan
 * 20261219_plan_ui_feedback_round, F3.2): charter, notice, wanted poster,
 * letter or note, ended ones with their mark stamped over them (`PaperMark`,
 * the sheet keeps its size and its seal), someone else's as a sealed letter
 * or a sealed roll with nothing but its title and a hint. Styles in `src/styles/quests.css` and
 * `paper.css`; every size is in em, so boards scale them.
 */
import { useEffect, useState } from 'react';
import WaxSeal, { type WaxColor } from '../base/WaxSeal';
import { loadPortraitUrl } from '../../lib/characters/portrait';
import { PaperInk, PaperMark, PaperTear } from '../paper/PaperMark';
import type { QuestEnding, QuestImage, QuestPaper as PaperKind } from '../../lib/quests/quest';

export type PaperState = 'open' | QuestEnding | 'sealed';

export interface PaperContent {
  paper: PaperKind;
  state: PaperState;
  /** Small caps line above the title (category, who gave it) */
  kicker: string;
  title: string;
  body: string;
  /** Until when or for whom: on its tag, unless that says something else */
  footLeft?: string;
  footRight?: string;
  progress?: { done: number; total: number } | null;
  image?: QuestImage | null;
  /** New, or a draft */
  badge?: { label: string } | null;
  /** "Only for …" */
  forLabel?: string | null;
  /** Letters: who wrote it */
  sign?: string | null;
  /** Color of the seal of a letter or charter, null for none; missing: the usual one */
  wax?: WaxColor | null;
  /** Sealed letters: words on the envelope itself instead of a line below it */
  written?: string;
}

export interface PaperLabels {
  wanted: string;
  wantedSub: string;
  /** Word on the mark of each ending */
  endings: Record<QuestEnding, string>;
  /** Below a sealed paper that says nothing else */
  sealedText: string;
}

/** A stable number from an id: rotations, torn edges and offsets */
export function paperHash(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index++) hash = (hash * 31 + id.charCodeAt(index)) | 0;
  return Math.abs(hash);
}

// Decrypted pictures, kept for the page so boards and bag share them
const imageCache = new Map<string, Promise<string | null>>();

/** A picture that is no file of its own (a paper in a shop): keeps its object URL and answers the reference that shows it */
export function keepPicture(id: string, url: string): { path: string; key: string } {
  const path = `kept:${id}`;
  imageCache.set(path, Promise.resolve(url));
  return { path, key: 'kept' };
}

/** Object URL of a quest picture (uploads are encrypted like portraits) */
export function useQuestImage(image: QuestImage | null | undefined): string | null {
  const path = image?.source === 'upload' ? image.path : null;
  const key = image?.source === 'upload' ? image.key : null;
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path || !key) {
      setUrl(null);
      return;
    }
    let active = true;
    let pending = imageCache.get(path);
    if (!pending) {
      pending = loadPortraitUrl({ path, key });
      imageCache.set(path, pending);
    }
    void pending.then((loaded) => {
      if (active) setUrl(loaded);
    });
    return () => {
      active = false;
    };
  }, [path, key]);
  return url;
}

function PaperImage({ image, className = '' }: { image: QuestImage | null | undefined; className?: string }) {
  const url = useQuestImage(image);
  if (!url || !image) return null;
  return (
    <div className={`realm-qp__img ${image.ink ? 'realm-qp__img--ink' : ''} ${className}`}>
      <img src={url} alt="" />
    </div>
  );
}

function WantedPortrait({ image }: { image: QuestImage | null | undefined }) {
  const url = useQuestImage(image);
  return (
    <div className={`realm-qp__img ${!image || image.ink ? 'realm-qp__img--ink' : ''}`}>
      {url ? (
        <img src={url} alt="" />
      ) : (
        <svg viewBox="0 0 80 90" preserveAspectRatio="xMidYMid slice" className="realm-qp__silhouette" aria-hidden="true">
          <rect className="realm-qp__silhouette-ground" width="80" height="90" />
          <path d="M40 16c11 0 17 8 17 18 0 8-3 13-7 17l2 4c14 4 24 12 26 35H2c2-23 12-31 26-35l2-4c-4-4-7-9-7-17 0-10 6-18 17-18z" className="realm-qp__silhouette-figure" />
        </svg>
      )}
    </div>
  );
}

function Progress({ progress }: { progress: PaperContent['progress'] }) {
  if (!progress || progress.total === 0) return null;
  return (
    <div className="realm-qp__progress" aria-hidden="true">
      {Array.from({ length: Math.min(progress.total, 8) }, (_, index) => (
        <i key={index} className={index < progress.done ? 'is-on' : ''} />
      ))}
    </div>
  );
}

/** The one tag of a paper: what the reader should know first */
export const paperTag = ({ badge, forLabel, footLeft, state }: PaperContent): string | null => badge?.label ?? forLabel ?? (state === 'open' ? footLeft : null) ?? null;

function Foot({ content: { footRight, ...content } }: { content: PaperContent }) {
  // An ended quest keeps the foot it had, so its sheet stays the same size
  const footLeft = paperTag({ ...content, state: 'open' }) === content.footLeft ? undefined : content.footLeft;
  if (!footLeft && !footRight) return null;
  return (
    <div className="realm-qp__foot">
      <span>{footLeft}</span>
      <b>{footRight}</b>
    </div>
  );
}

function Sheet({ content, labels }: { content: PaperContent; labels: PaperLabels }) {
  const { paper, state } = content;
  if (state === 'sealed') {
    return (
      <div className="realm-qp__sheet">
        {paper === 'charter' ? (
          <div className="realm-qp__roll" aria-hidden="true">
            <i />
            <i />
            <span className="realm-qp__seal">
              <WaxSeal />
            </span>
          </div>
        ) : (
          <div className="realm-qp__envelope" aria-hidden="true">
            <b className="realm-paper__pocket" />
            <b className="realm-paper__flap--down" />
            {content.written && <span className="realm-qp__written">{content.written}</span>}
            <span className="realm-qp__seal">
              <WaxSeal color={content.wax ?? 'blue'} />
            </span>
          </div>
        )}
        {!content.written && content.title && <div className="realm-qp__title">{content.title}</div>}
        {!content.written && (content.body || !content.title) && <p className="realm-qp__body">{content.body || labels.sealedText}</p>}
      </div>
    );
  }
  const ending = state === 'open' ? null : state;
  return (
    <div className="realm-qp__sheet">
      <PaperInk ending={ending}>
      {paper === 'wanted' ? (
        <>
          <div className="realm-qp__headline">{labels.wanted}</div>
          <div className="realm-qp__kicker">{labels.wantedSub}</div>
          <WantedPortrait image={content.image} />
          <div className="realm-qp__title">{content.title}</div>
          {content.body && <p className="realm-qp__body">{content.body}</p>}
          {content.footRight && (
            <div className="realm-qp__foot">
              <b>{content.footRight}</b>
            </div>
          )}
        </>
      ) : paper === 'letter' ? (
        <>
          <div className="realm-qp__title">{content.title}</div>
          <PaperImage image={content.image} />
          {content.body && <p className="realm-qp__body">{content.body}</p>}
          {content.sign && <div className="realm-qp__sign">– {content.sign}</div>}
        </>
      ) : paper === 'note' ? (
        <>
          <div className="realm-qp__title">{content.title}</div>
          <PaperImage image={content.image} />
          {content.body && <p className="realm-qp__body">{content.body}</p>}
        </>
      ) : (
        <>
          {content.kicker && <div className="realm-qp__kicker">{content.kicker}</div>}
          <div className="realm-qp__title">{content.title}</div>
          <PaperImage image={content.image} />
          {content.body && <p className="realm-qp__body">{content.body}</p>}
          <Progress progress={content.progress} />
          <Foot content={content} />
        </>
      )}
      </PaperInk>
      {/* On the edge of the sheet, so not inside the writing */}
      {(paper === 'letter' || paper === 'charter') && content.wax !== null && (
        <span className="realm-qp__seal">
          <WaxSeal color={content.wax ?? (paper === 'letter' ? 'blue' : undefined)} />
        </span>
      )}
      {ending && <PaperMark ending={ending} label={labels.endings[ending]} />}
    </div>
  );
}

interface QuestPaperProps {
  id: string;
  content: PaperContent;
  labels: PaperLabels;
  /** On the quest bag: no nail, a softer shadow */
  lying?: boolean;
  /** Accessible name of the button */
  label?: string;
  onOpen?: () => void;
  /** Turned straight (previews) */
  straight?: boolean;
}

export default function QuestPaperView({ id, content, labels, lying = false, label, onOpen, straight = false }: QuestPaperProps) {
  const hash = paperHash(id);
  const tag = paperTag(content);
  const ending = content.state === 'open' || content.state === 'sealed' ? undefined : content.state;
  const rotation = straight ? 0 : ((hash % 9) - 4) * 0.75;
  const offset = straight ? 0 : (hash >> 4) % 3;
  const torn = content.paper === 'notice' || content.paper === 'wanted' || content.paper === 'note';
  const className = [
    'realm-qp',
    `realm-qp--${content.state === 'sealed' ? 'sealed' : content.paper}`,
    torn && content.state !== 'sealed' ? `realm-qp--torn-${(hash >> 2) % 2}` : '',
    lying ? 'realm-qp--lying' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = { '--qp-r': `${rotation}deg`, '--qp-y': `${offset * 0.6}em` } as React.CSSProperties;
  const inner = (
    <>
      {content.state !== 'sealed' && <span className="realm-qp__nail" aria-hidden="true" />}
      <Sheet content={content} labels={labels} />
      {ending === 'failed' && <PaperTear />}
      {tag && <span className="realm-qp__tag">{tag}</span>}
    </>
  );
  if (!onOpen) {
    return (
      <div className={className} style={style} data-end={ending}>
        {inner}
      </div>
    );
  }
  return (
    <button type="button" className={className} style={style} data-end={ending} onClick={onOpen} aria-label={[label ?? content.title, ending && labels.endings[ending]].filter(Boolean).join(', ')}>
      {inner}
    </button>
  );
}
