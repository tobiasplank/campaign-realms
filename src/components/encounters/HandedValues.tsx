/**
 * Books what a DM role handed over from earlier fights while the owner is on
 * a fight page (`CharacterLink`): whoever goes straight into the next fight
 * must not enter it unhurt. Asked rolls stay stored for the sheet. Renders
 * nothing and loads on its own, so the page starts without it.
 */
import { useEffect } from 'react';
import { useOwnerPlayRequests } from '../play/usePlayRequests';

type HandedValuesProps = Parameters<typeof useOwnerPlayRequests>[0] & {
  /** Told whether everything that waited is stored */
  onIdle?: ((idle: boolean) => void) | undefined;
};

export default function HandedValues({ onIdle, ...props }: HandedValuesProps) {
  const { idle } = useOwnerPlayRequests(props);
  useEffect(() => onIdle?.(idle), [idle, onIdle]);
  return null;
}
