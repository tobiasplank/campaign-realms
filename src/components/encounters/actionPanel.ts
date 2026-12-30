/**
 * What the action panel of a running encounter takes and remembers (phases
 * P6c, G2; EncounterAttacks.tsx): its props, the chosen action, its steps and
 * categories (plan 20261229_plan_fight_field.md), how a reaction prompt or the
 * sheet opens it, and what a player keeps for the own turn.
 */
import type { Say } from '../../lib/ui/address';
import type { ReactNode } from 'react';
import type { SpellAction } from '../../lib/encounters/spellActions';
import type { OutgoingEvent } from '../../lib/encounters/client';
import type { AttackMode, AttackOption } from '../../lib/encounters/events';
import type { FeatureAction } from '../../lib/encounters/features';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import type { ChaseValues } from '../../lib/encounters/pursuit';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import type { CastOption } from '../../lib/play/spellbook';
import type { ActAction } from '../../lib/play/standardActions';
import type { TranslationDictionary } from '../../i18n/en';
import type { OwnPlay, PlayBlock } from './CharacterLink';
import type { TargetNote } from './TargetPicker';
import type { CharacterPicture } from './useCharacterPortraits';

/** Classes of a list of actions (ActionCards.tsx) */
export const ACTION_LIST = 'realm-surface realm-list-rule realm-picture-rows';

/** `reaction`: a melee attack taken as an Opportunity Attack (S2); `act`: a standard action, `feature`: the place of the feature that gives it */
export type Choice = { from: 'option'; index: number; reaction?: true } | { from: 'spell'; index: number } | { from: 'feature'; index: number } | { from: 'custom' } | { from: 'act'; action: ActAction; feature?: number };

export interface ActionPanelProps {
  dictionary: TranslationDictionary;
  /** The reader, whose device keeps the rolls of checks */
  userId: string;
  state: EncounterState;
  isDm: boolean;
  /** Combatants the reader may act with */
  canAttackWith: (item: Combatant) => boolean;
  /** Weapon attacks of player characters from their sheets, by character id */
  pcAttacks: ReadonlyMap<string, AttackOption[]>;
  /** Attacks per Attack action of player characters (Extra Attack, G4), by character id */
  pcAttackCount: ReadonlyMap<string, number>;
  /** Spells of player characters from their sheets, by character id */
  pcSpells: ReadonlyMap<string, SpellAction[]>;
  /** Their sheets with the rules content, for the details of a spell */
  pcSheets: ReadonlyMap<string, DerivedSheet>;
  lang: string;
  /** Class features with a Bonus Action or Reaction, by character id (S2) */
  pcFeatures: ReadonlyMap<string, FeatureAction[]>;
  /** Speed of each player character's sheet, for the movement chip */
  pcSpeed: ReadonlyMap<string, number>;
  /** Play states of the reader's own characters (spell slots) */
  ownPlay: ReadonlyMap<string, OwnPlay>;
  /** Own characters whose play state can't be written here, with the reason (S0, B4) */
  blockedPlay: ReadonlyMap<string, PlayBlock>;
  /** Values to grab and tear loose from the characters' sheets, by character id */
  pcChase: ReadonlyMap<string, ChaseValues>;
  /** Exhaustion of a combatant now */
  exhaustionNow: (item: Combatant) => number;
  /** In a pursuit: how far a target is for the chosen action */
  distance?: (from: string, to: string, option: AttackOption | null) => TargetNote | null;
  /** Card portraits of player characters (G1) */
  portraits: ReadonlyMap<string, CharacterPicture>;
  busy: boolean;
  say: Say;
  /** Sends the events; resolves to whether they were stored */
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
  /** A reaction prompt's choice (G5): who reacts, with which spell, against whom; read once when the panel mounts */
  preset?: ReactionPreset;
  /** A character's sheet parts (limited uses), shown among the actions (G2) */
  sheetParts?: (actor: Combatant) => ReactNode;
  /** What the player keeps for the own turn; lives beside the panel, which starts anew with every reaction prompt */
  noted: NotedAction | null;
  onNote: (noted: NotedAction | null) => void;
  /** DM roles roll covered: checks go to DM roles alone */
  veiled?: boolean;
  /** Two columns: the list stays on the left, what is aimed at stands on the right */
  split?: boolean;
  /** Whose Action, Bonus Action and Reaction stand elsewhere on the page already; `own`: those of every own character */
  shownEconomy?: string | null;
  /** In two columns, while nothing is aimed at outside the own turn */
  idle?: ReactNode;
  /** Below what is aimed at */
  foot?: (primary: boolean) => ReactNode;
}

/** The panel's steps: choose, aim, read what happened */
export type PanelStep = 'field' | 'target' | 'rolls';

export const FIELD_CATEGORIES = ['attacks', 'spells', 'actions', 'checks'] as const;
export type FieldCategory = (typeof FIELD_CATEGORIES)[number];

/** An action chosen before the own turn: in this window only, nobody else sees it */
export interface NotedAction {
  actor: string;
  choice: Choice;
  /** Its name, to show and to find it again when the lists of the sheet changed */
  name: string;
  targets: string[];
  mode: AttackMode;
  /** The way the spell is cast */
  cast: CastOption | null;
  points: number;
}

/** What a reaction prompt or the character's sheet (S2) opens the panel with */
export interface ReactionPreset {
  key: string;
  actor: string;
  spell?: string;
  /** Key of a class feature (a reaction prompt chose Uncanny Dodge, Deflect Attacks, ...) */
  feature?: string;
  /** Name of a weapon's attack option (the sheet's weapon cards) */
  attack?: string;
  target?: string;
}
