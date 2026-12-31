/**
 * Geography and organization of the wiki as folders with lines, like those of
 * the world register: what lies in a place, the parts of an organization and
 * its members (redesign, plan 20261230_plan_redesign_foundation.md).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Icon from '../base/Icon';
import { EntryLink, ItemPicture, type EntryListProps } from './EntryLink';
import { typeName } from './shared';
import { folderArrows } from '../world/folderArrows';
import { formatMessage } from '../../lib/ui/format';
import { ancestors, type WikiItem, type WikiTreeNode } from '../../lib/wiki/graph';
import '../../styles/world.css';

interface CodexTreeProps extends EntryListProps {
  nodes: readonly WikiTreeNode[];
  along: 'locatedIn' | 'partOf';
  current: WikiItem | undefined;
  newIds: ReadonlySet<string>;
}

export default function CodexTree({ nodes, along, current, newIds, ...list }: CodexTreeProps) {
  const { t, graph } = list;
  const members = (item: WikiItem) => (along === 'partOf' ? (graph.members.get(item.id) ?? []) : []);
  // At first the uppermost entries and what lies in them
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(nodes.map((node) => node.item.id)));
  const way = useMemo(() => {
    if (!current) return '';
    const from = along === 'partOf' ? (current.payload.links.memberOf ?? []).map((id) => graph.byId.get(id)).filter((group) => group !== undefined) : [];
    return [current, ...from].flatMap((item) => [...(item === current ? [] : [item]), ...ancestors(graph, item, along)].map((step) => step.id)).join(' ');
  }, [current, graph, along]);
  // A chosen entry opens its way; what the reader closes afterwards stays closed
  useEffect(() => {
    if (way) setOpen((before) => new Set([...before, ...way.split(' ')]));
  }, [way]);
  const toggle = (id: string) =>
    setOpen((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const row = (item: WikiItem, about: string, fold?: ReactNode) => (
    <div className="realm-folder-row">
      {fold || <span className="realm-folder-dot" />}
      <EntryLink item={item} list={list} className="realm-folder-name" current={item === current}>
        <ItemPicture item={item} />
        <span className="min-w-0">
          <span className={item === current ? 'realm-folder-title realm-chosen' : 'realm-folder-title'}>{item.payload.title}</span> <span className="realm-folder-type">{about}</span>
          {newIds.has(item.id) && <span className="text-2xs font-semibold text-gold"> {t.reads.new}</span>}
        </span>
      </EntryLink>
    </div>
  );
  const entry = ({ item, children }: WikiTreeNode): ReactNode => {
    const people = members(item);
    const isOpen = open.has(item.id);
    const holds = children.length + people.length > 0;
    return (
      <li key={item.id}>
        {row(
          item,
          (along === 'partOf' && item.payload.links.partOf?.rank) || typeName(item.payload, t),
          holds && (
            <button type="button" className="realm-folder-fold" aria-expanded={isOpen} aria-label={formatMessage(t.list.folder, { name: item.payload.title })} onClick={() => toggle(item.id)}>
              <Icon name={isOpen ? 'minus' : 'plus'} />
            </button>
          ),
        )}
        {holds && isOpen && (
          <ul>
            {people.map((person) => (
              <li key={person.id}>{row(person, person.payload.rank ?? typeName(person.payload, t))}</li>
            ))}
            {children.map(entry)}
          </ul>
        )}
      </li>
    );
  };

  return (
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- arrow keys between the names, which are real links
    <ul className="realm-folders" onKeyDown={folderArrows}>
      {nodes.map(entry)}
    </ul>
  );
}
