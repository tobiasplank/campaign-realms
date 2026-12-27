/**
 * What the search of the family tree found, below its field (plan
 * documentation/20261224_plan_world_tree.md, phase 3). Loads with the first
 * search.
 */
import { WorldResults } from './WorldFolders';
import type { ComponentProps } from 'react';
import styles from '../../styles/world-tree.late.css?url';

export { styles };

export default function WorldFound({ empty, ...list }: ComponentProps<typeof WorldResults> & { empty: string }) {
  return <div className="realm-world-found">{list.results.length > 0 ? <WorldResults {...list} /> : <p className="p-2 text-xs text-fg-muted">{empty}</p>}</div>;
}
