/**
 * A chosen participant of a prepared encounter comes later (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 6, house rule): how many of them, in which round and whether players know.
 */
import { useEffect, useState } from 'react';
import '../../styles/fight.css';
import '../../i18n/parts/arrivals';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { TranslationDictionary } from '../../i18n/en';
import { announcedAtFirst, canBeSecret, type Arrival } from '../../lib/encounters/latecomers';
import type { PreparedParticipant } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import NumberStepper from '../base/NumberStepper';
import Tag from '../base/Tag';
import ArrivalFields from './ArrivalFields';

interface ArrivalDialogProps {
  dictionary: TranslationDictionary;
  lang: string;
  item: PreparedParticipant;
  name: string;
  /** No room for another participant: all of them or none */
  whole: boolean;
  speedOf: (item: PreparedParticipant) => Promise<number | null>;
  onClose: () => void;
  /** Null: there from the start */
  onSet: (count: number, arrival: Arrival | null) => void;
}

export default function ArrivalDialog({ dictionary, lang, item, name, whole, speedOf, onClose, onSet }: ArrivalDialogProps) {
  const t = dictionary.arrivals;
  const [count, setCount] = useState(item.count);
  const [arrival, setArrival] = useState<Arrival>({ round: item.arrives ?? 3, announced: item.arrives === undefined ? announcedAtFirst(item) : item.announced === true });
  const [speed, setSpeed] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    // Without it a common Speed stands there, which can be changed
    speedOf(item).then((found) => active && setSpeed(found), (err: unknown) => console.error('[encounters] Reading the Speed failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once for the participant the dialog opened for
  }, []);
  const set = (next: Arrival | null) => {
    onSet(count, next);
    onClose();
  };
  return (
    <Dialog
      open
      size="sm"
      title={formatMessage(t.comesLaterNamed, { name })}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button onClick={item.arrives === undefined ? onClose : () => set(null)}>{item.arrives === undefined ? dictionary.ui.cancel : t.fromStart}</Button>
          <Button variant="primary" onClick={() => set(arrival)}>
            {t.apply}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {item.count > 1 && !whole && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm">{t.count}</span>
            <NumberStepper value={count} min={1} max={item.count} onChange={setCount} label={t.count} decreaseLabel={dictionary.encounters.countLess} increaseLabel={dictionary.encounters.countMore} />
          </div>
        )}
        <h3 className="realm-fight-heading">
          {t.title} <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
        </h3>
        <ArrivalFields dictionary={dictionary} lang={lang} from={1} value={arrival} onChange={setArrival} secret={canBeSecret(item.source)} speed={speed} />
      </div>
    </Dialog>
  );
}
