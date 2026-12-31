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
import { headCut, type CampaignCrops } from '../../lib/images/campaignCrops';
import { smallCover } from '../../lib/images/coverFiles';
import type { ImageCrop } from '../../lib/images/crop';
import '../../styles/head-picture.css';

interface Props {
  id: ArtId;
  /** The painting of the dark mode, where it is another one */
  night?: ArtId;
  /** A picture of the page's own (the campaign's cover) in place of the painting */
  own?: { src: string } | null;
  /** The point the picture stays centred on, in percent */
  at?: { x: number; y: number };
  /** The parts chosen for this head; they win over `at` */
  crops?: CampaignCrops;
  /** Pages that begin with the painting (dashboards); other pages show a lower strip */
  tall?: boolean;
}

/** Paintings are 21:9, and cover their area: a low, wide window decides by its width, a narrow one by the height */
const SIZES = { tall: '(max-width: 799.98px) max(100vw, 1004px), max(100vw, 1214px)', low: '(max-width: 799.98px) max(100vw, 700px), max(100vw, 840px)' };

/** Phones pack three dots into a pixel; under the veil two thirds of them look the same at half the bytes */
const PHONE_SIZES = { tall: 'max(68vw, 292px)', low: '68vw' };

/** A part drawn larger than the whole picture needs more pixels; sizes of the tall head */
const zoomOf = (part: ImageCrop | undefined) => (part ? Math.min(3, 1 / part.width, 1 / part.height) : 1);
const cutSizes = (phone: ImageCrop, wide: ImageCrop | undefined) =>
  `(max-width: 480px) calc(680px * ${zoomOf(phone).toFixed(1)}), (max-width: 799.98px) calc(max(100vw, 1004px) * ${zoomOf(phone).toFixed(1)}), calc(max(100vw, 1214px) * ${zoomOf(wide).toFixed(1)})`;

const positioned = (at: Props['at']) => at && { objectPosition: `${at.x}% ${at.y}%` };

/** `mode`: shown in this mode only; the hidden one is lazy, so it is never loaded */
function Painting({ id, at, tall, crops, mode }: Pick<Props, 'id' | 'at' | 'tall' | 'crops'> & { mode?: 'dark' | 'light' }) {
  const image = artFor(id);
  if (!image) return null;
  const small = crops?.phone ?? crops?.head;
  // The square cut for phones is another picture, a chosen part belongs to the whole one
  const phone = small ? '' : artPhoneSrcSet(id);
  const sizes = small ? cutSizes(small, crops?.head) : tall ? SIZES.tall : SIZES.low;
  return (
    <picture data-art-mode={mode}>
      {phone && <source media="(max-width: 480px)" type="image/avif" srcSet={phone} sizes={tall ? PHONE_SIZES.tall : PHONE_SIZES.low} />}
      <source type="image/avif" srcSet={artSrcSet(id, 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={artSrcSet(id, 'webp')} sizes={sizes} />
      <img src={`${artUrl(id)}?v=${image.v}`} alt="" loading={mode ? 'lazy' : 'eager'} fetchPriority="high" decoding="async" style={positioned(at)} />
    </picture>
  );
}

/** From this zoom on, the small file of a cover would look blurred on a phone */
const LARGE_FROM = 1.5;

/** An own cover: phones load its small file, unless they show a small part of it */
export function OwnCover({ src, at, crops }: { src: string } & Pick<Props, 'at' | 'crops'>) {
  const small = smallCover(src);
  const part = crops?.phone ?? crops?.head;
  return (
    <picture>
      {small !== src && zoomOf(part) < LARGE_FROM && <source media="(max-width: 480px)" srcSet={small} />}
      <img src={src} alt="" loading="eager" fetchPriority="high" decoding="async" style={positioned(at)} />
    </picture>
  );
}

export default function HeadPicture({ id, night, own, at, crops, tall = false }: Props) {
  if (!own && !artFor(id)) return null;
  const chosen = crops && headCut(crops);
  return (
    <div className="realm-head-picture" data-head-picture data-tall={tall || undefined} data-cut={chosen?.cut} style={chosen?.style} aria-hidden="true">
      {own ? (
        <OwnCover src={own.src} at={at} crops={crops} />
      ) : (
        <>
          {night && <Painting id={night} tall={tall} mode="dark" />}
          <Painting id={id} at={at} tall={tall} crops={crops} mode={night && 'light'} />
        </>
      )}
    </div>
  );
}
