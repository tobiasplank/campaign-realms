/**
 * A painted bar of hit points that fills: what comes back in light red, the
 * dark red follows, the number counts along. Without movement it shows the
 * end at once.
 */
import type { CSSProperties } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';

interface HitPointRiseProps {
  from: number;
  to: number;
  max: number;
  /** Fills now; before that the bar stands at `from` */
  rising: boolean;
  /** Place in the row of those who fill one after the other */
  index?: number;
  t: Pick<TranslationDictionary['rests'], 'ofMax'>;
}

const percent = (value: number, max: number) => `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%`;

export default function HitPointRise({ from, to, max, rising, index = 0, t }: HitPointRiseProps) {
  const [before, after] = t.ofMax.split('{now}');
  return (
    <span className="realm-rise" data-rising={(rising && to > from) || undefined} style={{ '--rise-from': percent(from, max), '--rise-to': percent(to, max), '--rise-count-from': from, '--rise-count-to': to, '--rise-at': index } as CSSProperties}>
      <span className="realm-rise__bar" aria-hidden="true">
        <i className="realm-rise__new" />
        <i className="realm-rise__old" />
      </span>
      <span className="realm-rise__text" aria-hidden="true">
        {before}
        <i />
        {formatMessage(after ?? '', { max })}
      </span>
      <span className="sr-only">{formatMessage(t.ofMax, { now: rising ? to : from, max })}</span>
    </span>
  );
}
