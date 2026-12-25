/**
 * What the action panel of a running encounter takes and remembers (phases
 * P6c, G2; EncounterAttacks.tsx): its props, the chosen action, its tabs and
 * how a reaction prompt or the sheet opens it.
 */
import type { Say } from '../../lib/ui/address';
import type { ReactNode } from 'react';
import type { SpellAction } from '../../lib/encounters/spellActions';
import type { OutgoingEvent } from '../../lib/encounters/client';
import type { AttackOption } from '../../lib/encounters/events';
import type { FeatureAction } from '../../lib/encounters/features';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import type { ChaseValues } from '../../lib/encounters/pursuit';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import type { ActAction } from '../../lib/play/standardActions';
import type { TranslationDictionary } from '../../i18n/en';
import type { OwnPlay, PlayBlock } from './CharacterLink';
import type { TargetNote } from './TargetPicker';
import type { CharacterPicture } from './useCharacterPortraits';

/** `reaction`: a melee attack taken as an Opportunity Attack (S2); `act`: a standard action that names a creature (Help) */
export type Choice = { from: 'option'; index: number; reaction?: true } | { from: 'spell'; index: number } | { from: 'feature'; index: number } | { from: 'custom' } | { from: 'act'; action: ActAction };

export interface ActionPanelProps {
  dictionary: TranslationDictionary;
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
  /** The acting character's sheet parts (limited uses, standard actions), shown in the Actions tab (G2) */
  sheetParts?: ReactNode;
  /** Players outside their turn: the panel offers their Reactions first (S2) */
  reactionMode?: boolean;
}

/** The panel's tabs (G2): pick an action or a spell, then the target, then read the rolls */
export type PanelTab = 'actions' | 'spells' | 'target' | 'rolls';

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
