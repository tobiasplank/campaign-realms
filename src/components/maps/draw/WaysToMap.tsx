/** Drawing or uploading: the choice at the top of both dialogs for a new map (plan 20261224_plan_map_drawing.md, step 6). */
import OptionCard from '../../base/OptionCard';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { mapIcon } from '../../../lib/icons/maps';

export type WayToMap = 'draw' | 'upload';

export default function WaysToMap({ lang, value, onChange }: { lang: Locale; value: WayToMap; onChange: (way: WayToMap) => void }) {
  const t = getTranslations(lang).mapDrawing.setUp;
  return (
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t.ways}>
      <OptionCard title={t.draw} description={t.drawText} icon={mapIcon('brush')} checked={value === 'draw'} onSelect={() => onChange('draw')} />
      <OptionCard title={t.upload} description={t.uploadText} icon="upload" checked={value === 'upload'} onSelect={() => onChange('upload')} />
    </div>
  );
}
