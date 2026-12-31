/**
 * Beside the family tree and below the folders (redesign): what has no place
 * or no organization yet and what stands alone, and for DM roles the articles
 * that are not in the register.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { LooseNotes } from './EntryWords';
import WorldPicture, { type Articles } from './WorldPicture';
import '../../i18n/parts/codex';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { WorldGraph, WorldNode } from '../../lib/world';
import type { WorldViewKind } from '../../lib/world/views';
import '../../styles/campaign.css';
import '../../styles/world.css';

/** Rows shown before "Show all" */
const SHOWN = 6;

export interface WikiTakeOver {
  count: number;
  busy: boolean;
  run: () => void;
}

interface WorldAsideProps {
  /** Persons and characters without a place, or without an organization */
  loose: readonly WorldNode[];
  /** Places or organizations with nothing above and below them */
  lone: readonly WorldNode[];
  graph: WorldGraph;
  kind: WorldViewKind;
  articles: Articles;
  dictionary: TranslationDictionary;
  /** Open, found or left last: its row is always there */
  selected: string | null;
  isDm: boolean;
  takeOver: WikiTakeOver | null;
  onSelect: (id: string) => void;
}

function LooseEntries({ title, hint, nodes, graph, kind, articles, dictionary, selected, onSelect }: Pick<WorldAsideProps, 'graph' | 'kind' | 'articles' | 'dictionary' | 'selected' | 'onSelect'> & { title: string; hint?: string; nodes: readonly WorldNode[] }) {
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
                <LooseNotes node={node} graph={graph} kind={kind} dictionary={dictionary} />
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

export default function WorldAside({ loose, lone, isDm, takeOver, ...list }: WorldAsideProps) {
  const t = list.dictionary.world.page;
  if (loose.length + lone.length === 0 && !takeOver) return null;
  const byPlace = list.kind === 'geographic';
  const parts = [
    { key: 'lone', title: byPlace ? t.lonePlaces : t.loneGroups, nodes: lone },
    { key: 'loose', title: byPlace ? t.loose : t.looseGroup, hint: isDm ? t.looseHint : undefined, nodes: loose },
  ];
  return (
    <div className="realm-world-aside">
      {parts.map(
        ({ key, ...part }) => part.nodes.length > 0 && <LooseEntries key={key} {...part} {...list} />,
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
