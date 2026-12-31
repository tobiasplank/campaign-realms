/**
 * Books what a DM role handed over from earlier fights while the owner is on
 * a fight page (`CharacterLink`): whoever goes straight into the next fight
 * must not enter it unhurt. Renders
 * nothing and loads on its own, so the page starts without it.
 */
import { useEffect } from 'react';
import { useOwnerPlayRequests } from '../play/usePlayRequests';

type HandedValuesProps = Parameters<typeof useOwnerPlayRequests>[0] & {
  /** Told whether everything that waited is stored */
  onIdle?: ((idle: boolean) => void) | undefined;
  /** Told whether a fight may be booked: no rest from before it waits */
  onRested: (rested: boolean) => void;
};

export default function HandedValues({ onIdle, onRested, ...props }: HandedValuesProps) {
  const { idle, rested } = useOwnerPlayRequests(props);
  useEffect(() => onIdle?.(idle), [idle, onIdle]);
  useEffect(() => onRested(rested), [rested, onRested]);
  return null;
}
