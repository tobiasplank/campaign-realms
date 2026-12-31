/**
 * Choosing the parts of a campaign's cover: the frame for the overview has
 * the format its head has in this very window, and the preview below is that
 * head made small, with its fade and the title. Always shown through `later`,
 * which brings the styles.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Alert from '../../base/Alert';
import ImageCropEditor, { styles } from '../../base/ImageCropEditor';
import { artFor, bannerPresetOf } from '../../../lib/art';
import { aspectOf, CAMPAIGN_IMAGE_USES, headBox, PHONE_BOX, shownPart, unchosenPart, type CampaignCrops, type CampaignImageUse, type HeadBox } from '../../../lib/images/campaignCrops';
import { cropFrameStyle, type ImageCrop } from '../../../lib/images/crop';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../styles/head-picture.css';

export { styles };

interface Props {
  src: string;
  title: string;
  value: CampaignCrops;
  onChange: (value: CampaignCrops) => void;
  labels: TranslationDictionary['imageUpload'];
}

/** Where a head without a chosen part holds its picture (head-picture.css) */
const HELD = { wide: { x: 0.5, y: 0.45 }, phone: { x: 0.66, y: 0.45 } };
/** Drawn larger than this, a picture looks blurred */
const BLURRED_FROM = 2;
/** We store covers hardly larger (COVER_SIZES in compressor.ts), so another file would not help */
const LARGE_FILE = 1920;

const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
const ownBox = () => headBox(window.innerWidth, rem());

/** The size of the head in this window */
function useOwnBox(): HeadBox {
  const [box, setBox] = useState(ownBox);
  useEffect(() => {
    const measure = () => setBox(ownBox());
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return box;
}

/** The head of the overview in its own size, drawn as small as there is room */
function HeadSample({ src, crop, box, wide, title }: { src: string; crop: ImageCrop; box: HeadBox; wide: boolean; title: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setScale(element.clientWidth / box.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [box.width]);
  return (
    <div ref={frame} className={`realm-crop-sample ${wide ? '' : 'realm-crop-sample--phone'}`} style={{ aspectRatio: String(aspectOf(box)) }} aria-hidden="true">
      <div className="realm-crop-sample__head" style={{ width: box.width, height: box.height, transform: `scale(${scale})` }}>
        <div className="realm-head-picture" style={{ height: '100%', '--realm-head-shade': `var(--realm-head-shade-${wide ? 'wide' : 'phone'})` } as CSSProperties}>
          <img src={src} alt="" style={cropFrameStyle(crop)} />
        </div>
        <p className="realm-crop-sample__title">{title}</p>
      </div>
    </div>
  );
}

export default function CampaignCropEditor({ src, title, value, onChange, labels }: Props) {
  const box = useOwnBox();
  const [image, setImage] = useState<{ aspect: number; width: number } | null>(null);
  const t = labels.cover;
  const preset = bannerPresetOf(src);

  const frame = (use: CampaignImageUse, ratio: number): ImageCrop | null => {
    if (use === 'card') return null;
    const aspect = aspectOf(use === 'head' ? box : PHONE_BOX);
    const part = (use === 'phone' && value.phone) || value.head;
    if (part) return shownPart(part, ratio, aspect);
    const cut = use === 'phone' && preset ? artFor(preset)?.phone?.cut : undefined;
    if (!cut) return unchosenPart(ratio, aspect, use === 'head' ? HELD.wide : HELD.phone);
    // Phones show a square cut of a painting, which begins at this share of what is left beside it
    const inside = unchosenPart(1, aspect, HELD.phone);
    const side = 1 / ratio;
    return { ...inside, x: (1 - side) * parseFloat(cut) + inside.x * side, width: inside.width * side };
  };

  const sample = (use: CampaignImageUse, crop: ImageCrop) => {
    if (use === 'card') return null;
    const wide = use === 'head';
    const shown = wide ? box : PHONE_BOX;
    // Paintings come in larger sizes than the one shown here
    const pixels = image ? (preset ? Math.max(image.width, ...(artFor(preset)?.widths ?? [])) : image.width) * crop.width : shown.width;
    return (
      <div className="space-y-2">
        <p className="text-2xs text-fg-secondary">{wide ? t.headSample : t.phoneSample}</p>
        <HeadSample src={src} crop={crop} box={shown} wide={wide} title={title || t.sampleTitle} />
        {shown.width / pixels > BLURRED_FROM && <Alert tone="warning">{preset || (image && image.width >= LARGE_FILE) ? t.small : t.smallFile}</Alert>}
      </div>
    );
  };

  return (
    <ImageCropEditor<CampaignImageUse>
      src={src}
      alt={labels.previewAlt}
      uses={CAMPAIGN_IMAGE_USES}
      value={value}
      onChange={(crops) => onChange({ ...crops, ...(image && { ratio: image.aspect }) })}
      labels={labels}
      hint={(use) => (use === 'head' ? t.headHint : use === 'phone' ? t.phoneHint : labels.cropHint)}
      aspects={{ head: aspectOf(box), phone: aspectOf(PHONE_BOX) }}
      frame={frame}
      onImage={setImage}
      sample={sample}
    />
  );
}
