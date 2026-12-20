/**
 * UserAvatar: a member's profile picture (plan
 * documentation/20261219_plan_ui_feedback_round.md, 2.1). Falls back to the
 * first letter of the name on a tinted disc. Optional status ring (ready,
 * waiting, offline …) and a small character portrait in the lower right
 * corner ("goobi plays Thorin").
 *
 * Decorative when the name stands beside it; pass `alt` only when it stands
 * alone.
 */
import { useState } from 'react';
import { toAssetProxyUrl } from '../../lib/assets';

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type UserAvatarRing = 'none' | 'success' | 'warning' | 'muted' | 'accent';

const SIZES: Record<UserAvatarSize, { box: string; text: string; badge: string }> = {
  xs: { box: 'h-6 w-6', text: 'text-2xs', badge: 'h-3 w-3' },
  sm: { box: 'h-8 w-8', text: 'text-xs', badge: 'h-4 w-4' },
  md: { box: 'h-11 w-11', text: 'text-sm', badge: 'h-5 w-5' },
  lg: { box: 'h-16 w-16', text: 'text-xl', badge: 'h-7 w-7' },
  xl: { box: 'h-24 w-24', text: 'text-3xl', badge: 'h-9 w-9' },
};

const RINGS: Record<UserAvatarRing, string> = {
  none: 'ring-1 ring-line-subtle',
  success: 'ring-2 ring-success ring-offset-2 ring-offset-surface',
  warning: 'ring-2 ring-warning ring-offset-2 ring-offset-surface',
  muted: 'ring-2 ring-line ring-offset-2 ring-offset-surface opacity-70',
  accent: 'ring-2 ring-line-gold ring-offset-2 ring-offset-surface',
};

interface UserAvatarProps {
  /** Profile picture URL (stored or proxy form); null shows the initial */
  src: string | null | undefined;
  name: string;
  size?: UserAvatarSize;
  ring?: UserAvatarRing;
  /** Picture of the character the member plays, shown as a small badge */
  characterSrc?: string | null;
  /** Small dot at the top right: online */
  online?: boolean;
  alt?: string;
  className?: string;
}

/** First letter of the name, upper case (grapheme-safe enough for names) */
export function initialOf(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toLocaleUpperCase() : '?';
}

function Picture({ src, className, onError }: { src: string; className: string; onError: () => void }) {
  return <img src={src} alt="" className={className} loading="lazy" decoding="async" onError={onError} />;
}

export default function UserAvatar({ src, name, size = 'sm', ring = 'none', characterSrc, online, alt, className = '' }: UserAvatarProps) {
  const [broken, setBroken] = useState<string | null>(null);
  const [badgeBroken, setBadgeBroken] = useState<string | null>(null);
  const url = toAssetProxyUrl(src);
  const badge = toAssetProxyUrl(characterSrc);
  const dims = SIZES[size];
  return (
    <span className={`relative inline-flex shrink-0 ${dims.box} ${className}`} role={alt ? 'img' : undefined} aria-label={alt} aria-hidden={alt ? undefined : true}>
      <span className={`flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-surface-hover font-serif font-bold text-gold ${dims.text} ${RINGS[ring]}`}>
        {url && broken !== url ? <Picture src={url} className="h-full w-full object-cover" onError={() => setBroken(url)} /> : initialOf(name)}
      </span>
      {badge && badgeBroken !== badge && (
        <span className={`absolute -bottom-1 -right-1 overflow-hidden rounded-full border-2 border-surface bg-surface ${dims.badge}`}>
          <Picture src={badge} className="h-full w-full object-cover" onError={() => setBadgeBroken(badge)} />
        </span>
      )}
      {online && <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full border-2 border-surface bg-success" />}
    </span>
  );
}
