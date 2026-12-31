/**
 * One recipient while something is shared out: picture and name, beside or
 * below them what changes. Experience Points and coins use the same one.
 */
import type { ReactNode } from 'react';
import HolderFace, { type HolderPicture } from '../shared/HolderFace';
import { useSettled } from '../../../lib/ui/useSettled';
import type { Recipient } from './shared';

interface ShareRowProps {
  recipient: Recipient;
  /** Picture of a character or NPC; undefined for the chest of a party */
  picture: HolderPicture | undefined;
  /** Beside the name: level, what is missing */
  about?: ReactNode;
  /** At the end of the first line: the amount or its field */
  end?: ReactNode;
  /** What screen readers hear after the name once typing rests */
  spoken: string;
  /** A surface of its own, with the change across its width (coin stacks) */
  alone?: boolean;
  children: ReactNode;
}

export default function ShareRow({ recipient, picture, about, end, spoken, alone = false, children }: ShareRowProps) {
  const heard = useSettled(spoken);
  return (
    <li className={`grid grid-cols-[auto_minmax(0,1fr)_auto] content-start items-center gap-x-3.5 gap-y-1 p-3${alone ? ' realm-surface' : ''}`}>
      <span className={alone ? undefined : 'row-span-2 self-start'}>
        <HolderFace holder={recipient.key} picture={picture} />
      </span>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className="realm-picture-rows__name">{recipient.name}</span>
        {about}
      </p>
      {end}
      <div className={alone ? 'col-span-3 min-w-0 space-y-3 pt-2' : 'col-span-2 col-start-2 min-w-0 space-y-1'}>{children}</div>
      <p className="sr-only" aria-live="polite">{`${recipient.name}: ${heard}`}</p>
    </li>
  );
}
