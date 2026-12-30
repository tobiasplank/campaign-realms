/**
 * The card of one recipient while something is shared out: picture and name,
 * below them what changes. Experience Points, coins and items use the same one.
 */
import type { ReactNode } from 'react';
import EntityAvatar from '../../base/EntityAvatar';
import CharacterAvatar from '../../character/CharacterAvatar';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import { useSettled } from '../../../lib/ui/useSettled';
import type { Recipient } from './shared';

export type ShareFace = Pick<CardSummary, 'portrait' | 'art'>;

interface ShareCardProps {
  recipient: Recipient;
  /** Picture of a character or NPC; undefined for the chest of a party */
  face: ShareFace | undefined;
  /** Beside the name: level, what is reached */
  about?: ReactNode;
  /** At the end of the first line: the amount or its field */
  aside?: ReactNode;
  /** What screen readers hear after the name once typing rests */
  spoken: string;
  children: ReactNode;
}

export default function ShareCard({ recipient, face, about, aside, spoken, children }: ShareCardProps) {
  const heard = useSettled(spoken);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] content-start items-center gap-x-3 gap-y-2 rounded-xl border border-line-subtle bg-surface p-3">
      {face || !recipient.key.startsWith('party:') ? <CharacterAvatar portrait={face?.portrait ?? null} art={face?.art} /> : <EntityAvatar src={null} fallback="package" size="md" />}
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <span className="break-words text-sm font-semibold text-fg">{recipient.name}</span>
        {about}
      </p>
      {aside}
      <div className="col-span-3 min-w-0 space-y-1">{children}</div>
      <p className="sr-only" aria-live="polite">{`${recipient.name}: ${heard}`}</p>
    </li>
  );
}
