/**
 * EntityAvatar: the picture of a creature, character, NPC or SRD entry
 * wherever its name shows (plan 20261214_plan_content_images_and_srd_editing.md,
 * phases I4 and I5). Shows the crop of the image in a round or square frame
 * and falls back to an icon when there is no picture yet (or a silhouette
 * for unknown NPCs). The picture is decorative when the name stands beside
 * it; pass `alt` only when it stands alone.
 */
import { useState } from 'react';
import Icon from './Icon';
import type { IconName } from './Icon';
import { cropFrameStyle, type ImageCrop } from '../../lib/images/crop';

/** `md-lg` is `md` on phones and `lg` from 640px on */
export type EntityAvatarSize = 'xs' | 'sm' | 'md' | 'md-lg' | 'lg' | 'xl';

const SIZES: Record<EntityAvatarSize, string> = {
  xs: 'h-6 w-6 text-2xs',
  sm: 'h-8 w-8 text-xs',
  md: 'h-12 w-12 text-base',
  'md-lg': 'h-12 w-12 text-base sm:h-24 sm:w-24 sm:text-3xl',
  lg: 'h-24 w-24 text-3xl',
  xl: 'h-40 w-40 text-5xl',
};

interface EntityAvatarProps {
  /** Object or proxy URL of the picture; null shows the fallback */
  src: string | null | undefined;
  crop?: ImageCrop | null;
  size?: EntityAvatarSize;
  shape?: 'round' | 'square';
  /** Icon without a picture */
  fallback?: IconName;
  /** Accessible text when the picture stands without its name */
  alt?: string;
  className?: string;
}

export default function EntityAvatar({ src, crop, size = 'sm', shape = 'round', fallback = 'user', alt, className = '' }: EntityAvatarProps) {
  const [broken, setBroken] = useState<string | null>(null);
  const showImage = src && broken !== src;
  const frame = `${SIZES[size]} ${shape === 'round' ? 'rounded-full' : 'rounded-md'} relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-line-subtle bg-surface-sunken text-fg-muted`;
  return (
    <span className={`${frame} ${className}`} role={alt ? 'img' : undefined} aria-label={alt} aria-hidden={alt ? undefined : true}>
      {showImage ? <img src={src} alt="" loading="lazy" decoding="async" style={cropFrameStyle(crop)} onError={() => setBroken(src)} /> : <Icon name={fallback} />}
    </span>
  );
}
