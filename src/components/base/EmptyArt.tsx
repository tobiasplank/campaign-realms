/**
 * Base primitive: an empty list with a painting (default artwork "empty-*").
 * `compact` (cards and tabs) shows it small above one sentence. `stage`
 * (whole pages and lists; plan 20261221/02, phase 5) shows it large, with
 * title, sentence and the main button over its faded lower edge. While a slot
 * has no painted picture only the texts show.
 */
import type { ReactNode } from 'react';
import Artwork from './Artwork';
import type { ArtId } from '../../lib/art';

interface CompactProps {
  size?: 'compact';
  art: ArtId;
  children: ReactNode;
  className?: string;
}

interface StageProps {
  size: 'stage';
  /** Without one only the texts show (nothing found) */
  art?: ArtId;
  title: string;
  /** Heading level the page needs */
  titleAs?: 'h2' | 'h3';
  /** One sentence */
  children: ReactNode;
  /** The page's main button; readers who can't add anything get none */
  action?: ReactNode;
  /** Text buttons below it: other ways on */
  more?: ReactNode;
  /** False for a stage below the fold: the picture then loads lazily */
  eager?: boolean;
  className?: string;
}

export default function EmptyArt(props: CompactProps | StageProps) {
  const { children, className } = props;
  if (props.size === 'stage') {
    const Title = props.titleAs ?? 'h2';
    return (
      <div className={['realm-empty-stage', className].filter(Boolean).join(' ')}>
        {props.art && <Artwork id={props.art} sizes="(min-width: 48rem) 46rem, 100vw" className="realm-empty-stage__art" eager={props.eager ?? true} brush />}
        <div className="realm-empty-stage__text">
          <Title>{props.title}</Title>
          {children && <p>{children}</p>}
          {props.action && <div className="realm-empty-stage__action">{props.action}</div>}
          {props.more && <div className="realm-empty-stage__more">{props.more}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className={['realm-empty-art', className].filter(Boolean).join(' ')}>
      <Artwork id={props.art} sizes="13rem" brush />
      <p>{children}</p>
    </div>
  );
}
