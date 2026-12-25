/**
 * One way past something on the track of a pursuit: which check or saving
 * throw, and against which DC (plan 20261221/05, phase 4, release 2).
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import { wayName } from '../../lib/encounters/chaseLog';
import { DC_MAX, type Way } from '../../lib/encounters/complicationEvents';
import { ABILITIES, SKILLS } from '../../lib/srd/vocabulary';
import { compareLabels } from '../../lib/ui/collate';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';

const CHOICES = [...SKILLS.map((skill) => ({ skill })), ...ABILITIES.map((save) => ({ save }))];
const keyOf = (way: (typeof CHOICES)[number] | Way): string => ('skill' in way ? `skill:${way.skill}` : `save:${way.save}`);

export default function WayFields({ dictionary, way, onChange }: { dictionary: TranslationDictionary; way: Way; onChange: (way: Way) => void }) {
  const t = dictionary.chase.scene.form;
  const texts = { t: dictionary.chase.log, abilities: dictionary.rules.abilities, skills: dictionary.rules.skills };
  const labelled = CHOICES.map((choice) => ({ value: keyOf(choice), label: wayName({ ...choice, dc: way.dc }, texts), save: 'save' in choice }));
  const options = [...labelled].sort((a, b) => Number(a.save) - Number(b.save) || (a.save ? 0 : compareLabels(a.label, b.label)));
  return (
    <>
      <SelectField
        className="min-w-40 flex-1"
        label={t.check}
        value={keyOf(way)}
        options={options}
        onChange={(value) => {
          const choice = CHOICES.find((entry) => keyOf(entry) === value);
          if (choice) onChange({ ...choice, dc: way.dc });
        }}
      />
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-fg">{t.dc}</p>
        <NumberStepper className="min-h-[2.875rem]" value={way.dc} min={1} max={DC_MAX} onChange={(dc) => onChange({ ...way, dc })} label={t.dc} decreaseLabel={t.easier} increaseLabel={t.harder} />
      </div>
    </>
  );
}
