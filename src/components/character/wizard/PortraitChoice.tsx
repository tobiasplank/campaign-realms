/**
 * The portrait of a character in the wizard: the painted ones of its species,
 * all others in a dialog, an own picture or none (plan 20261220, phase 8;
 * redesign, stage 6: it belongs to the person, not to the species).
 */
import { useState } from 'react';
import ArtPicture from '../../base/ArtPicture';
import Button from '../../base/Button';
import { later } from '../../base/Later';
import { portraitArt, speciesPortraits, type ArtId } from '../../../lib/art';
import { formatMessage } from '../../../lib/ui/format';
import PortraitImage from '../PortraitImage';
import { ChoiceHead } from './choice';
import { PortraitFileInput, PortraitTools } from './portraitTools';
import type { StepProps } from './types';
import { usePortraitUpload } from './usePortraitUpload';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../styles/sheet.css';

const PortraitGallery = later(() => import('./PortraitGallery'));

export default function PortraitChoice({ data, update, content, labels, t: tw, dictionary, pictures }: StepProps) {
  const t = tw.speciesStep;
  const painted = data.build.species ? speciesPortraits(data.build.species) : [];
  const upload = usePortraitUpload(data, update, tw.detailsStep, pictures);
  const [gallery, setGallery] = useState(false);
  const choose = (id: string) => (data.portrait ? upload.remove(id) : update({ art: id }));
  // A painted portrait of another species, chosen in the gallery, shows as its own choice
  const foreign = !data.portrait && data.art && !painted.some((id) => id === data.art) ? portraitArt(data.art) : null;
  const option = (id: ArtId, label: string, checked: boolean) => (
    <button key={id} type="button" role="radio" aria-checked={checked} aria-label={label} className={`realm-portrait-choice ${checked ? 'realm-chosen' : ''}`} onClick={() => choose(id)}>
      <ArtPicture id={id} />
    </button>
  );
  return (
    <section className="space-y-3" aria-label={t.portraitTitle}>
      <ChoiceHead title={t.portraitTitle}>
        <Button size="sm" icon="image" onClick={() => setGallery(true)}>
          {t.portraitAll}
        </Button>
      </ChoiceHead>
      {(painted.length > 0 || foreign || data.portrait) && (
        <div role="radiogroup" aria-label={t.portraitTitle} className="realm-portrait-choices">
          {data.portrait && (
            <button type="button" role="radio" aria-checked aria-label={t.portraitOwn} className="realm-portrait-choice realm-chosen" onClick={upload.open}>
              <PortraitImage portrait={data.portrait} alt={formatMessage(dictionary.characters.card.portraitAlt, { name: data.name })} className="realm-art" />
            </button>
          )}
          {painted.map((id, index) => option(id, formatMessage(t.portraitOption, { number: index + 1 }), !data.portrait && data.art === id))}
          {foreign && option(foreign, t.portraitChosen, true)}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4">
        <Button size="sm" icon="upload" busy={upload.uploading} onClick={upload.open}>
          {upload.uploading ? tw.detailsStep.portraitUploading : t.portraitUpload}
        </Button>
        {!data.portrait && (
          <Button size="sm" icon="image-off" aria-pressed={!data.art} disabled={!data.art} onClick={() => update({ art: undefined })}>
            {t.portraitNone}
          </Button>
        )}
      </div>
      {gallery && (
        <PortraitGallery open onClose={() => setGallery(false)} selected={data.portrait ? null : (data.art ?? null)} onSelect={choose} content={content} labels={labels} t={t} closeLabel={dictionary.ui.close} />
      )}
      <PortraitFileInput upload={upload} />
      <PortraitTools data={data} update={update} upload={upload} dictionary={dictionary} t={tw.detailsStep} />
    </section>
  );
}
