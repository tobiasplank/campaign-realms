/**
 * Base primitive: one of the default artworks (public/art, "pnpm art") as a
 * responsive picture (AVIF, then WebP). `tint` lays the theme's accent over
 * the neutral painting, so it sits in every theme. A slot without a painted
 * picture renders nothing. A slot with a painted light mode version
 * (`<id>-light`, plan 20261220 phase 8) renders both; CSS shows the one of the
 * current mode, and the hidden one is never loaded (lazy, not displayed);
 * `eager` then counts for the current mode's picture alone, in the browser.
 */
import { artFor, artSrcSet, artUrl, isArtId, type ArtId } from '../../lib/art';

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
  /** An uneven, brush-like faded edge (empty states) */
  brush?: boolean;
}

export default function Artwork({ id, sizes = '100vw', alt = '', tint = false, eager = false, className, brush = false }: Props) {
  const image = artFor(id);
  if (!image) return null;
  const lightId = `${id}-light`;
  const light = isArtId(lightId) && artFor(lightId) ? lightId : null;
  const classes = ['realm-art', brush && 'realm-art--brush', className].filter(Boolean).join(' ');
  if (light) {
    // On the server the mode is unknown (it may follow the device), so both stay lazy there
    const mode = typeof document === 'undefined' ? null : document.documentElement.getAttribute('data-mode') === 'light' ? 'light' : 'dark';
    return (
      <>
        <Painting id={id} sizes={sizes} alt={alt} tint={tint} eager={eager && mode === 'dark'} className={classes} mode="dark" />
        <Painting id={light} sizes={sizes} alt={alt} tint={tint} eager={eager && mode === 'light'} className={classes} mode="light" />
      </>
    );
  }
  return <Painting id={id} sizes={sizes} alt={alt} tint={tint} eager={eager} className={classes} />;
}

interface PaintingProps {
  id: ArtId;
  sizes: string;
  alt: string;
  tint: boolean;
  eager: boolean;
  className: string;
  mode?: 'dark' | 'light';
}

function Painting({ id, sizes, alt, tint, eager, className, mode }: PaintingProps) {
  const image = artFor(id);
  if (!image) return null;
  const { widths, ratio, v } = image;
  const [w, h] = ratio.split(' / ').map(Number);
  const width = widths[widths.length - 1];
  return (
    <picture className={className} data-tint={tint || undefined} data-art-mode={mode}>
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
