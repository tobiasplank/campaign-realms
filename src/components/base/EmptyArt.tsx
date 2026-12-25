/**
 * Base primitive: an empty list with a painting (default artwork "empty-*").
 * `compact` (cards and tabs) shows it small above one sentence. `stage`
 * (whole pages and lists; plan 20261221/02, phase 5) shows it large, with
 * title, sentence and the main button over its faded lower edge. While a slot
 * has no painted picture only the texts show. While the member lacks a key of
 * the page's campaign nobody knows whether the list is empty: then it says so.
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import Artwork from './Artwork';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/identity';
import { pageLocale } from '../../i18n/load';
import type { ArtId } from '../../lib/art';
import { missingKeys, onMissingKeys } from '../../lib/campaign/missingKeys';

interface CompactProps {
  size?: 'compact';
  art: ArtId;
  children: ReactNode;
  className?: string;
}

interface StageProps {
  size: 'stage';
  art: ArtId;
  title: string;
  /** Heading level the page needs */
  titleAs?: 'h2' | 'h3';
  /** One sentence */
  children: ReactNode;
  /** The page's main button; readers who can't add anything get none */
  action?: ReactNode;
  /** False for a stage below the fold: the picture then loads lazily */
  eager?: boolean;
  className?: string;
}

export default function EmptyArt(props: CompactProps | StageProps) {
  const { art, className } = props;
  const missing = useSyncExternalStore(onMissingKeys, missingKeys, () => null);
  const keys = missing && getTranslations(pageLocale()).campaignKeys.status;
  const children = keys ? keys[missing] : props.children;
  if (props.size === 'stage') {
    const Title = props.titleAs ?? 'h2';
    return (
      <div className={['realm-empty-stage', className].filter(Boolean).join(' ')}>
        <Artwork id={art} sizes="(min-width: 48rem) 46rem, 100vw" className="realm-empty-stage__art" eager={props.eager ?? true} brush />
        <div className="realm-empty-stage__text">
          <Title>{keys ? keys.missing : props.title}</Title>
          <p>{children}</p>
          {!keys && props.action && <div className="realm-empty-stage__action">{props.action}</div>}
        </div>
      </div>
    );
  }
  return (
    <div className={['realm-empty-art', className].filter(Boolean).join(' ')}>
      <Artwork id={art} sizes="13rem" brush />
      <p>{children}</p>
    </div>
  );
}
