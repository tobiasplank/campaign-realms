/**
 * Books what a DM role handed over from earlier fights while the owner is on
 * a fight page (`CharacterLink`): whoever goes straight into the next fight
 * must not enter it unhurt. Asked rolls stay stored for the sheet. Renders
 * nothing and loads on its own, so the page starts without it.
 */
import { useOwnerPlayRequests } from '../play/usePlayRequests';

export default function HandedValues(props: Parameters<typeof useOwnerPlayRequests>[0]) {
  useOwnerPlayRequests(props);
  return null;
}
