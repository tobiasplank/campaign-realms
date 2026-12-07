/** The matched search word in another language, under an entry's name */
import { useSearchAlias } from './searchContext';

export default function SearchAlias({ id }: { id: string }) {
  const alias = useSearchAlias()(id);
  return alias ? <span className="block text-2xs font-normal text-fg-faint">{alias}</span> : null;
}
