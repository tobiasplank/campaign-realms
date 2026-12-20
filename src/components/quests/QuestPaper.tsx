/**
 * One quest as a paper on a board or on the quest bag (plan
 * 20261219_plan_ui_feedback_round, F3.2): charter, notice, wanted poster,
 * letter or note, with the states done (green stamp), failed (red stamp,
 * scorched edge) and sealed (someone else's quest: an envelope). Styles in
 * `src/styles/quests.css`; every size is in em, so boards scale them.
 */
import { useEffect, useState } from 'react';
import { loadPortraitUrl } from '../../lib/characters/client';
import type { QuestImage, QuestPaper as PaperKind } from '../../lib/quests/quest';

export type PaperState = 'open' | 'done' | 'failed' | 'sealed';

export interface PaperContent {
  paper: PaperKind;
  state: PaperState;
  /** Small caps line above the title (category, who gave it) */
  kicker: string;
  title: string;
  body: string;
  footLeft?: string;
  footRight?: string;
  progress?: { done: number; total: number } | null;
  image?: QuestImage | null;
  badge?: { label: string; tone: 'new' | 'draft' } | null;
  /** Letters: "Only for …" */
  forLabel?: string | null;
  /** Letters: who wrote it */
  sign?: string | null;
}

export interface PaperLabels {
  wanted: string;
  wantedSub: string;
  done: string;
  failed: string;
  sealedText: string;
}

const SEAL_PATH = 'M30 3c5 0 7 3 11 4s8 1 10 5 0 8 2 12-1 8-3 11-1 8-5 10-7 1-11 3-6 4-10 3-7-4-11-6-6-5-7-9 1-8 0-12 1-8 4-11 5-6 9-7 6-3 11-3z';

export function Seal({ fill, mark }: { fill: string; mark: string }) {
  return (
    <svg viewBox="0 0 60 60" aria-hidden="true">
      <path d={SEAL_PATH} fill={fill} />
      <circle cx="30" cy="30" r="16" fill="none" stroke={mark} strokeWidth="2" />
      <path d="M30 20 36 30 30 40 24 30Z" fill={mark} />
    </svg>
  );
}

/** A stable number from an id: rotations, torn edges and offsets */
export function paperHash(id: string): number {
  let hash = 0;
  for (let index = 0; index < id.length; index++) hash = (hash * 31 + id.charCodeAt(index)) | 0;
  return Math.abs(hash);
}

// Decrypted pictures, kept for the page so boards and bag share them
const imageCache = new Map<string, Promise<string | null>>();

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
          <rect width="80" height="90" fill="#a99a78" />
          <path d="M40 16c11 0 17 8 17 18 0 8-3 13-7 17l2 4c14 4 24 12 26 35H2c2-23 12-31 26-35l2-4c-4-4-7-9-7-17 0-10 6-18 17-18z" fill="#6b4a2a" />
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

function Foot({ content }: { content: PaperContent }) {
  if (!content.footLeft && !content.footRight) return null;
  return (
    <div className="realm-qp__foot">
      <span>{content.footLeft}</span>
      <b>{content.footRight}</b>
    </div>
  );
}

function Sheet({ content, labels }: { content: PaperContent; labels: PaperLabels }) {
  const { paper, state } = content;
  if (state === 'sealed') {
    return (
      <div className="realm-qp__sheet">
        <div className="realm-qp__envelope">
          <span className="realm-qp__seal">
            <Seal fill="#3d3d3d" mark="#777" />
          </span>
        </div>
        <p className="realm-qp__body">{content.body || labels.sealedText}</p>
      </div>
    );
  }
  const stamp = state === 'done' ? labels.done : state === 'failed' ? labels.failed : null;
  return (
    <div className="realm-qp__sheet">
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
          <span className="realm-qp__seal">
            <Seal fill="#1f3f7a" mark="#5d86cf" />
          </span>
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
          {paper === 'charter' && (
            <span className="realm-qp__seal">
              <Seal fill="#8f1c24" mark="#c84049" />
            </span>
          )}
        </>
      )}
      {stamp && <span className="realm-qp__stamp">{stamp}</span>}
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
  const rotation = straight ? 0 : ((hash % 9) - 4) * 0.75;
  const offset = straight ? 0 : (hash >> 4) % 3;
  const torn = content.paper === 'notice' || content.paper === 'wanted' || content.paper === 'note' || content.state === 'failed';
  const className = [
    'realm-qp',
    `realm-qp--${content.state === 'sealed' ? 'sealed' : content.paper}`,
    content.state !== 'open' && content.state !== 'sealed' ? `realm-qp--${content.state}` : '',
    torn ? `realm-qp--torn-${content.state === 'failed' ? 2 : (hash >> 2) % 2}` : '',
    lying ? 'realm-qp--lying' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style = { '--qp-r': `${rotation}deg`, '--qp-y': `${offset * 0.6}em` } as React.CSSProperties;
  const inner = (
    <>
      <span className="realm-qp__nail" aria-hidden="true" />
      {content.badge && <span className={`realm-qp__badge ${content.badge.tone === 'draft' ? 'realm-qp__badge--draft' : ''}`}>{content.badge.label}</span>}
      <Sheet content={content} labels={labels} />
      {content.forLabel && <span className="realm-qp__for">{content.forLabel}</span>}
    </>
  );
  if (!onOpen) {
    return (
      <div className={className} style={style}>
        {inner}
      </div>
    );
  }
  return (
    <button type="button" className={className} style={style} onClick={onOpen} aria-label={label ?? content.title}>
      {inner}
    </button>
  );
}
