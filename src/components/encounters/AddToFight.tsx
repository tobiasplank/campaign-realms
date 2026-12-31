/**
 * DM roles add someone to the running fight: at once, or for a later round
 * (plan documentation/20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 6, house rule), and whether players may know of it yet.
 */
import { useState } from 'react';
import '../../i18n/parts/arrivals';
import '../../i18n/parts/base';
import type { Arrival } from '../../lib/encounters/latecomers';
import type { SourceOption } from '../../lib/encounters/sources';
import SegmentedControl from '../base/SegmentedControl';
import Tag from '../base/Tag';
import ArrivalFields from './ArrivalFields';
import ParticipantPicker, { styles, type ParticipantPickerProps } from './ParticipantPicker';

export { styles };

interface AddToFightProps extends Omit<ParticipantPickerProps, 'onAdd'> {
  lang: string;
  /** The round that runs; 0 before the first one. Null in a pursuit, where the distance counts and not the round */
  round: number | null;
  onAdd: (option: SourceOption, arrival: Arrival | null) => void;
}

export default function AddToFight({ lang, round, onAdd, ...picker }: AddToFightProps) {
  const { dictionary } = picker;
  const t = dictionary.arrivals;
  const from = Math.max(1, round ?? 1);
  const [arrival, setArrival] = useState<Arrival | null>(null);
  // The fight has gone on since
  const shown = arrival && round !== null ? { ...arrival, round: Math.max(from + 1, arrival.round) } : null;
  return (
    <div className="space-y-4">
      {round !== null && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm font-semibold text-fg">{t.when}</span>
          <SegmentedControl
            label={t.when}
            value={shown ? 'later' : 'now'}
            options={[
              { value: 'now', label: t.now },
              { value: 'later', label: t.inRound },
            ]}
            onChange={(when) => setArrival(when === 'later' ? { round: from + 2, announced: false } : null)}
          />
          {shown && <Tag variant="gold">{dictionary.ui.houseRule}</Tag>}
        </div>
      )}
      {shown && (
        <div className="max-w-md space-y-2">
          <p className="text-center text-sm font-semibold text-fg">{t.title}</p>
          <ArrivalFields dictionary={dictionary} lang={lang} from={from} value={shown} onChange={setArrival} secret speed={null} />
          <p className="text-2xs text-fg-secondary">{t.charactersKnown}</p>
        </div>
      )}
      <ParticipantPicker {...picker} onAdd={(option) => onAdd(option, shown)} />
    </div>
  );
}
