/**
 * Characters and NPCs of the players pages (redesign, stage 9): with a large
 * portrait each, or as the rows of a table; phones show rows with a small
 * picture for both (party.css). The name opens the sheet from anywhere on the
 * tile; the menu and the actions lie above it.
 */
import type { ReactNode } from 'react';
import PortraitImage from '../../character/PortraitImage';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
import type { OverviewView } from './ViewToggle';
import '../../../styles/party.css';

export interface Person {
  id: string;
  name: string;
  /** Null: nothing to open for the reader */
  href: string | null;
  openLabel?: string;
  portrait: PortraitRef | null;
  art?: string;
  /** Who plays the character; stands before `what` */
  player?: string;
  /** Class and level, or the role of an NPC */
  what?: string;
  /** Golden words: the role in the party, what is asked for */
  role?: ReactNode;
  /** Where the sheet stands */
  state?: ReactNode;
  act?: ReactNode;
  menu: ReactNode;
}

export interface PersonColumns {
  name: string;
  player?: string;
  what: string;
  role: string;
  state: string;
}

interface PersonTilesProps {
  people: readonly Person[];
  view: OverviewView;
  /** `wide`: four across with a landscape picture (NPCs) */
  shape?: 'portrait' | 'wide';
  /** Heads the table */
  columns?: PersonColumns;
}

export default function PersonTiles({ people, view, shape = 'portrait', columns }: PersonTilesProps) {
  return (
    <div className="realm-people-area">
      {view === 'table' && columns && (
        <p className="realm-people-head" data-shape={shape} aria-hidden="true">
          <span>{columns.name}</span>
          {columns.player && <span>{columns.player}</span>}
          <span>{columns.what}</span>
          <span>{columns.role}</span>
          <span>{columns.state}</span>
        </p>
      )}
      <ul className="realm-surface realm-list-rule realm-people" data-view={view} data-shape={shape}>
        {people.map((person) => (
          <li key={person.id} className="realm-person">
            <span className="realm-person__picture">
              <PortraitImage portrait={person.portrait} art={person.art} alt="" className="realm-person__portrait" />
            </span>
            <span className="realm-person__name">
              {person.href ? (
                <a href={person.href} className="realm-person__open" title={person.openLabel}>
                  {person.name}
                </a>
              ) : (
                person.name
              )}
            </span>
            <span className="realm-person__who">
              {person.player && <span className="realm-person__player">{person.player}</span>}
              {person.player && person.what && <span className="realm-person__comma">, </span>}
              <span className="realm-person__what">{person.what}</span>
            </span>
            <span className="realm-person__role">{person.role}</span>
            <span className="realm-person__state">{person.state}</span>
            <span className="realm-person__act">{person.act}</span>
            <span className="realm-person__menu">{person.menu}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
