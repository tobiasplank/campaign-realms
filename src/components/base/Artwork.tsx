/**
 * Base primitive: one of the default artworks (public/art, "pnpm art") as a
 * responsive picture (AVIF, then WebP). `tint` lays the theme's accent over
 * the neutral painting, so it sits in every theme.
 */
import { ART, artSrcSet, artUrl, type ArtId } from '../../lib/art';

interface Props {
  id: ArtId;
  /** The rendered width for the browser's choice, e.g. "(min-width: 64rem) 50vw, 100vw" */
  sizes?: string;
  /** Empty for decoration (the default) */
  alt?: string;
  tint?: boolean;
  /** Above the fold: load at once */
  eager?: boolean;
  className?: string;
}

export default function Artwork({ id, sizes = '100vw', alt = '', tint = false, eager = false, className }: Props) {
  const { widths, ratio, v } = ART[id];
  const [w, h] = ratio.split(' / ').map(Number);
  const width = widths[widths.length - 1];
  return (
    <picture className={['realm-art', className].filter(Boolean).join(' ')} data-tint={tint || undefined}>
      <source type="image/avif" srcSet={artSrcSet(id, 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={artSrcSet(id, 'webp')} sizes={sizes} />
      <img
        src={`${artUrl(id)}?v=${v}`}
        alt={alt}
        width={width}
        height={Math.round((width * h) / w)}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
        decoding="async"
      />
    </picture>
  );
}
