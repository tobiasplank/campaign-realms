/**
 * Base primitive: an empty list with a small drawing above its text
 * (default artwork "empty-*", phase 6); only the text while the slot has no
 * painted picture.
 */
import type { ReactNode } from 'react';
import Artwork from './Artwork';
import type { ArtId } from '../../lib/art';

interface Props {
  art: ArtId;
  children: ReactNode;
  className?: string;
}

export default function EmptyArt({ art, children, className }: Props) {
  return (
    <div className={['realm-empty-art', className].filter(Boolean).join(' ')}>
      <Artwork id={art} sizes="13rem" brush />
      <p>{children}</p>
    </div>
  );
}
