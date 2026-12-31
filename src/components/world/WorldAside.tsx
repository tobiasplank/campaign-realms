/**
 * Beside the family tree and below the folders (redesign): what belongs to no
 * place yet, and for DM roles the articles that are not in the register.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import WorldPicture, { type Articles } from './WorldPicture';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { matchesKind, type WorldNode } from '../../lib/world';
import '../../styles/campaign.css';
import '../../styles/world.css';

/** Rows shown before "Show all" */
const SHOWN = 6;

/** The line under a name: its type, what the caller adds, and that only DM roles see it */
export const entryFacts = (node: WorldNode, dictionary: TranslationDictionary, ...more: (string | undefined)[]): string =>
  [dictionary.codex.types[node.payload.type], ...more, node.visibility !== 'party' ? dictionary.world.page.gmOnlyShort : undefined].filter(Boolean).join(', ');

export interface WikiTakeOver {
  count: number;
  busy: boolean;
  run: () => void;
}

interface WorldAsideProps {
  loose: readonly WorldNode[];
  articles: Articles;
  dictionary: TranslationDictionary;
  /** Open, found or left last: its row is always there */
  selected: string | null;
  isDm: boolean;
  takeOver: WikiTakeOver | null;
  onSelect: (id: string) => void;
}

function LooseEntries({ title, hint, nodes, articles, dictionary, selected, onSelect }: Pick<WorldAsideProps, 'articles' | 'dictionary' | 'selected' | 'onSelect'> & { title: string; hint?: string; nodes: readonly WorldNode[] }) {
  const t = dictionary.world.page;
  const [all, setAll] = useState(false);
  const everything = all || nodes.length <= SHOWN || nodes.findIndex((node) => node.id === selected) >= SHOWN;
  return (
    <section>
      <h2 className="realm-section-title">
        {title} <span>{nodes.length}</span>
      </h2>
      {hint && <p className="mb-3 text-2xs text-fg-secondary">{hint}</p>}
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {(everything ? nodes : nodes.slice(0, SHOWN)).map((node) => (
          <li key={node.id} aria-current={node.id === selected ? 'true' : undefined}>
            <button type="button" className="realm-picture-rows__link" data-entry={node.id} onClick={() => onSelect(node.id)}>
              <WorldPicture node={node} articles={articles} />
              <span className="min-w-0 flex-1">
                <span className="realm-picture-rows__name">{node.payload.title}</span>
                <span className="realm-picture-rows__detail">{entryFacts(node, dictionary)}</span>
              </span>
              <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
            </button>
          </li>
        ))}
      </ul>
      {!everything && (
        <Button variant="ghost" onClick={() => setAll(true)}>
          {formatMessage(t.showAll, { count: nodes.length })}
        </Button>
      )}
    </section>
  );
}

export default function WorldAside({ loose, articles, dictionary, selected, isDm, takeOver, onSelect }: WorldAsideProps) {
  const t = dictionary.world.page;
  if (loose.length === 0 && !takeOver) return null;
  // A kingdom at the very top belongs to nothing and needs no place
  const parts = [
    { key: 'lone', title: t.lonePlaces, nodes: loose.filter((node) => matchesKind(node.payload.type, 'place')) },
    { key: 'loose', title: t.loose, hint: isDm ? t.looseHint : undefined, nodes: loose.filter((node) => !matchesKind(node.payload.type, 'place')) },
  ];
  return (
    <div className="realm-world-aside">
      {parts.map(
        ({ key, ...part }) => part.nodes.length > 0 && <LooseEntries key={key} {...part} articles={articles} dictionary={dictionary} selected={selected} onSelect={onSelect} />,
      )}
      {takeOver && (
        <section>
          <h2 className="realm-section-title">{t.importHeading}</h2>
          <Button variant="ghost" icon="book-open" className="-ml-2 text-left" busy={takeOver.busy} onClick={takeOver.run} title={t.importHint}>
            {formatMessage(takeOver.count === 1 ? t.importOne : t.importCount, { count: takeOver.count })}
          </Button>
        </section>
      )}
    </div>
  );
}
