/**
 * Changes what gets in the way of the next round, or writes something of the
 * DM role's own (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 5 and phase 4, release 2; house rule). Holds for this round only.
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import '../../i18n/parts/chase';
import { AFFECTED, COMPLICATION_TEXT_MAX, LOSS_MAX, WAYS_MAX, type Affected, type Complication, type Way } from '../../lib/encounters/complicationEvents';
import { damageText } from '../../lib/encounters/chaseLog';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import SceneHead from './SceneHead';
import WayFields from './WayFields';

/** Feet per press of the loss */
const LOSS_STEP = 5;
const DAMAGES = ['1d4', '1d6', '1d8', '1d10', '2d6', '3d6'];

interface ComplicationFormProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  /** What it starts from; the words of a default table as the reader sees them */
  entry: Complication;
  words: string;
  /** A new way starts with it */
  dc: number;
  onApply: (entry: Complication) => void;
  onClose: () => void;
}

export default function ComplicationForm({ dictionary, lang, entry, words, dc, onApply, onClose }: ComplicationFormProps) {
  const t = dictionary.chase.scene;
  const [text, setText] = useState(words);
  const [affects, setAffects] = useState<Affected>(entry.affects);
  const [ways, setWays] = useState<Way[]>(entry.ways);
  const [loss, setLoss] = useState(entry.loss);
  const [damage, setDamage] = useState(entry.damage ?? '');
  const [veil, setVeil] = useState(entry.veil === true);
  const own = text.trim();
  const apply = () =>
    onApply({
      // Untouched words of a default table stay in every reader's own language
      ...(entry.id !== undefined && own === words ? { id: entry.id } : { text: own }),
      affects,
      ways,
      loss: ways.length > 0 ? loss : 0,
      ...(damage && ways.length > 0 ? { damage } : {}),
      ...(veil ? { veil: true } : {}),
    });

  return (
    <section className="rounded-xl border border-line-subtle bg-surface space-y-4 p-4" aria-labelledby="complication-form">
      <SceneHead id="complication-form" icon="pencil" title={words ? t.form.title : t.form.own} note={t.form.thisRound} />
      <TextField label={t.form.text} value={text} onChange={setText} maxLength={COMPLICATION_TEXT_MAX} required />
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-fg">{t.affects}</p>
        <SegmentedControl label={t.affects} value={affects} options={AFFECTED.map((value) => ({ value, label: t.form.sides[value] }))} onChange={setAffects} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-fg">{t.ways}</legend>
        {ways.map((way, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2">
            <WayFields dictionary={dictionary} way={way} onChange={(next) => setWays(ways.map((other, at) => (at === index ? next : other)))} />
            <Button size="sm" variant="ghost" icon="close" className="mb-1" aria-label={t.form.removeWay} onClick={() => setWays(ways.filter((_, at) => at !== index))} />
          </div>
        ))}
        {ways.length === 0 && <p className="text-xs text-fg-muted">{t.form.noWays}</p>}
        {ways.length < WAYS_MAX && (
          <Button size="sm" variant="ghost" icon="plus" onClick={() => setWays([...ways, { skill: 'acrobatics', dc }])}>
            {t.form.addWay}
          </Button>
        )}
      </fieldset>
      {ways.length > 0 && (
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-fg">{t.fails}</p>
            <NumberStepper className="min-h-[2.875rem]" value={loss} min={0} max={LOSS_MAX} step={LOSS_STEP} onChange={setLoss} label={t.fails} decreaseLabel={t.form.less} increaseLabel={t.form.more} format={(value) => formatMeasure(value, 'foot', lang)} />
          </div>
          <SelectField
            className="min-w-40 flex-1"
            label={t.form.damage}
            value={damage}
            options={[{ value: '', label: t.form.noDamage }, ...[...new Set([...DAMAGES, ...(entry.damage ? [entry.damage] : [])])].map((value) => ({ value, label: damageText(value, dictionary) }))]}
            onChange={setDamage}
          />
        </div>
      )}
      <Checkbox checked={veil} onChange={setVeil} label={formatMessage(t.form.veil, { hidden: dictionary.chase.closing.hidden })} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon="check" disabled={own === ''} onClick={apply}>
          {t.form.apply}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {t.form.cancel}
        </Button>
      </div>
    </section>
  );
}
