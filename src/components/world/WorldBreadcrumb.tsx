/**
 * World register (phase W0): the way to a chosen node. A file of its own, so
 * lists that only name places come without the picker (`WorldPicker.tsx`).
 */
import type { TranslationDictionary } from '../../i18n/en';
import { worldPath, type WorldGraph } from '../../lib/world';

/** "Continent > Kingdom > City", or "unknown" for nodes the reader can't open */
export default function WorldBreadcrumb({ graph, id, labels, className, unknown = labels.unknown }: { graph: WorldGraph | null; id: string; labels: TranslationDictionary['world']; className?: string; unknown?: string }) {
  const path = graph ? worldPath(graph, id) : [];
  if (path.length === 0) return <span className={className}>{unknown}</span>;
  return (
    <span className={className}>
      {path.map((item, index) => (
        <span key={item.id}>
          {index > 0 && <span className="text-fg-faint"> › </span>}
          {item.payload.title}
        </span>
      ))}
    </span>
  );
}
