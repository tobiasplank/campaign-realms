/** Who sees a map, one of three (plan 09, building plan 7; redesign, stage 8): for the map and for lifting its fog. */
import OptionCard from '../base/OptionCard';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/maps';
import type { MapAudience } from '../../lib/maps/audience';

type ShownTo = MapAudience['shownTo'];
const CHOICES: readonly ShownTo[] = ['party', 'selected', 'gm'];

export default function WhoSees({ lang, label, value, onChange }: { lang: Locale; label: string; value: ShownTo; onChange: (value: ShownTo) => void }) {
  const names = getTranslations(lang).maps.seen;
  return (
    <div className="grid gap-2" role="radiogroup" aria-label={label}>
      {CHOICES.map((choice) => (
        <OptionCard key={choice} title={names[choice]} checked={value === choice} onSelect={() => onChange(choice)} />
      ))}
    </div>
  );
}
