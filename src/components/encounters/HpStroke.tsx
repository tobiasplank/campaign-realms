/**
 * Hit points of the redesign (stage 7): one red brush stroke, bright as far as
 * they reach. `thin` is the line below the numbers of a row; the large one
 * carries them itself.
 */
import type { CSSProperties } from 'react';
import '../../styles/fight.css';

interface HpStrokeProps {
  hp: number;
  hpMax: number;
  /** Accessible name: whose hit points, or just what they are */
  label: string;
  /** The numbers as words ("31 of 44") */
  text: string;
  thin?: true;
}

export default function HpStroke({ hp, hpMax, label, text, thin }: HpStrokeProps) {
  const share = hpMax > 0 ? Math.min(1, Math.max(0, hp / hpMax)) : 0;
  return (
    <span className={thin ? 'realm-hp-stroke realm-hp-stroke--thin' : 'realm-hp-stroke'} style={{ '--realm-hp-share': `${share * 100}%` } as CSSProperties} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={hpMax} aria-valuenow={Math.min(hpMax, Math.max(0, hp))} aria-valuetext={text}>
      {!thin && <span aria-hidden="true">{text}</span>}
    </span>
  );
}
