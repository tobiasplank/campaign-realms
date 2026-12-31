/**
 * The painting behind the top of a page (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): it lies under the header
 * and the title and fades into the ground of the theme, dark or light. The
 * page around it is `relative isolate`; script on the painting carries
 * `realm-on-picture`.
 *
 * Every screen loads what it can show: a phone the square cut around the
 * motif, a wide screen up to 3840px. A page with a picture of its own (a
 * portrait) marks it with `data-head-picture`, and the header lies upon it as
 * upon this one (campaign-head.css). A slot without a painting draws nothing.
 */
import { artFor, artPhoneSrcSet, artSrcSet, artUrl, type ArtId } from '../../lib/art';
import '../../styles/head-picture.css';

interface Props {
  id: ArtId;
  /** The painting of the dark mode, where it is another one */
  night?: ArtId;
  /** A picture of the page's own (the campaign's cover) in place of the painting */
  own?: { src: string } | null;
  /** The point the picture stays centred on, in percent */
  at?: { x: number; y: number };
  /** Pages that begin with the painting (dashboards); other pages show a lower strip */
  tall?: boolean;
}

/** Paintings are 21:9, and cover their area: a low, wide window decides by its width, a narrow one by the height */
const SIZES = { tall: '(max-width: 799.98px) max(100vw, 1004px), max(100vw, 1214px)', low: '(max-width: 799.98px) max(100vw, 700px), max(100vw, 840px)' };

/** Phones pack three dots into a pixel; under the veil two thirds of them look the same at half the bytes */
const PHONE_SIZES = { tall: 'max(68vw, 292px)', low: '68vw' };

const positioned = (at: Props['at']) => at && { objectPosition: `${at.x}% ${at.y}%` };

/** `mode`: shown in this mode only; the hidden one is lazy, so it is never loaded */
function Painting({ id, at, tall, mode }: Pick<Props, 'id' | 'at' | 'tall'> & { mode?: 'dark' | 'light' }) {
  const image = artFor(id);
  if (!image) return null;
  const phone = artPhoneSrcSet(id);
  const sizes = tall ? SIZES.tall : SIZES.low;
  return (
    <picture data-art-mode={mode}>
      {phone && <source media="(max-width: 480px)" type="image/avif" srcSet={phone} sizes={tall ? PHONE_SIZES.tall : PHONE_SIZES.low} />}
      <source type="image/avif" srcSet={artSrcSet(id, 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={artSrcSet(id, 'webp')} sizes={sizes} />
      <img src={`${artUrl(id)}?v=${image.v}`} alt="" loading={mode ? 'lazy' : 'eager'} fetchPriority="high" decoding="async" style={positioned(at)} />
    </picture>
  );
}

export default function HeadPicture({ id, night, own, at, tall = false }: Props) {
  if (!own && !artFor(id)) return null;
  return (
    <div className="realm-head-picture" data-head-picture data-tall={tall || undefined} aria-hidden="true">
      {own ? (
        <img src={own.src} alt="" loading="eager" fetchPriority="high" decoding="async" style={positioned(at)} />
      ) : (
        <>
          {night && <Painting id={night} tall={tall} mode="dark" />}
          <Painting id={id} at={at} tall={tall} mode={night && 'light'} />
        </>
      )}
    </div>
  );
}
