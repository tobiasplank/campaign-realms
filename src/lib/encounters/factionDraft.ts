/**
 * Factions in the encounter wizard (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1). Without
 * factions of its own an encounter shows its sides as factions; the first
 * change turns them into real ones. Participants name their faction and keep
 * its side, so loot, Experience Points and difficulty need to know nothing of
 * factions. Pure.
 */
import { FACTION_NAME_MAX, FACTION_TONES, FACTIONS_MAX, relationOf, withRelation, type FactionRelation, type FactionSymbol, type FactionTone, type PreparedFaction, type RelationEntry } from './factions';
import { clip } from '../validate';
import type { EncounterSide } from './sides';
import type { SlideImage } from './slideImage';

/** What the wizard holds: null while the encounter has no factions of its own */
export interface FactionsDraft {
  factions: PreparedFaction[] | null;
  relations: RelationEntry[];
}

interface Member {
  side: EncounterSide;
  faction?: string;
}

const SIDE_LOOK: Record<EncounterSide, { tone: FactionTone; symbol: FactionSymbol }> = {
  players: { tone: 'moss', symbol: 'shield' },
  enemies: { tone: 'ruby', symbol: 'swords' },
  allies: { tone: 'river', symbol: 'crown' },
  neutral: { tone: 'slate', symbol: 'trees' },
};

const sideFaction = (side: EncounterSide): PreparedFaction => ({ id: side, ...SIDE_LOOK[side], side });

/** The sides as factions: ours and the opponents always, the others when somebody stands there */
export const sideFactions = (members: readonly Member[]): PreparedFaction[] =>
  (['players', 'enemies', 'allies', 'neutral'] as const).filter((side) => side === 'players' || side === 'enemies' || members.some((item) => item.side === side)).map(sideFaction);

/** The faction of a participant: the one it names, otherwise the first of its side */
export const factionOf = (factions: readonly PreparedFaction[], member: Member): PreparedFaction | undefined =>
  factions.find((item) => item.id === member.faction) ?? factions.find((item) => item.side === member.side);

/** The participant in this faction, on its side */
export function inFaction<T extends Member>(member: T, faction: Pick<PreparedFaction, 'id' | 'side'>): T {
  return { ...member, side: faction.side, faction: faction.id };
}

/** Every participant with its faction and that faction's side; the faction of its side is added when none fits */
export function aligned<T extends Member>(factions: readonly PreparedFaction[], members: readonly T[]): { factions: PreparedFaction[]; members: T[] } {
  const all = [...factions];
  const placed = members.map((member) => {
    let faction = factionOf(all, member);
    if (!faction && all.length < FACTIONS_MAX) {
      faction = sideFaction(member.side);
      all.push(faction);
    }
    return inFaction(member, faction ?? all.find((item) => item.side !== 'players') ?? all[0]);
  });
  return { factions: all, members: placed };
}

/** The first tone no faction has yet */
export const freeTone = (factions: readonly PreparedFaction[]): FactionTone => FACTION_TONES.find((tone) => !factions.some((item) => item.tone === tone)) ?? FACTION_TONES[0];

/** How two factions stand to each other from now on; towards the players it is the faction's side */
export function relate(draft: { factions: PreparedFaction[]; relations: RelationEntry[] }, a: string, b: string, relation: FactionRelation): { factions: PreparedFaction[]; relations: RelationEntry[] } {
  const ours = draft.factions.find((item) => item.side === 'players')?.id;
  if (a !== ours && b !== ours) return { factions: draft.factions, relations: withRelation(draft.relations, { a, b, relation }) };
  const other = a === ours ? b : a;
  const side = relation === 'allied' ? 'allies' : relation === 'hostile' ? 'enemies' : 'neutral';
  return { factions: draft.factions.map((item) => (item.id === other ? { ...item, side } : item)), relations: draft.relations };
}

/** The faction the members of a removed one go to: one of the same side, otherwise any that isn't the players' */
export function heirOf(factions: readonly PreparedFaction[], id: string): PreparedFaction | undefined {
  const gone = factions.find((item) => item.id === id);
  const others = factions.filter((item) => item.id !== id && item.side !== 'players');
  return others.find((item) => item.side === gone?.side) ?? others[0];
}

export const relationInDraft = (draft: { factions: PreparedFaction[]; relations: RelationEntry[] }, a: PreparedFaction, b: PreparedFaction): FactionRelation => relationOf(draft.relations, a, b);

/** Something of the campaign that becomes a faction: an organization of the world or an adventuring party */
export interface FactionSource {
  /** `world:<id>` or `party:<id>` */
  ref: string;
  name: string;
  image?: SlideImage;
  side: EncounterSide;
  symbol: FactionSymbol;
  /** Players don't know it from the world yet */
  hidden?: boolean;
  /** Who comes along */
  members: { source: 'pc' | 'npc' | 'party'; ref: string }[];
}

/** Whether a party of characters becomes our side: while our side is still the plain one */
export const becomesOurs = (factions: readonly PreparedFaction[], source: Pick<FactionSource, 'side'>): boolean =>
  source.side === 'players' && factions.some((item) => item.side === 'players' && !item.name && !item.ref);

/**
 * The draft with a faction from the campaign: a party of characters is our
 * side while that one is plain, and allied otherwise. Members already in the
 * encounter move over, the others join.
 */
export function adopt<T extends { source: string; ref: string } & Member>(
  factions: readonly PreparedFaction[],
  participants: readonly T[],
  source: FactionSource,
  newId: () => string,
  join: (member: FactionSource['members'][number], side: EncounterSide) => T,
): { factions: PreparedFaction[]; participants: T[]; id: string } {
  const ours = becomesOurs(factions, source) ? factions.find((item) => item.side === 'players') : undefined;
  const name = clip(source.name, FACTION_NAME_MAX);
  const look = { ...(name ? { name } : {}), ...(source.image ? { image: source.image } : {}), ref: source.ref };
  const side = source.side === 'players' ? 'allies' : source.side;
  const faction: PreparedFaction = ours ? { ...ours, ...look } : { id: newId(), ...look, tone: freeTone(factions), symbol: source.symbol, side, ...(source.hidden ? { hidden: true as const } : {}) };
  const isMember = (item: T) => source.members.some((member) => member.source === item.source && member.ref === item.ref);
  const joining = source.members.filter((member) => !participants.some((item) => item.source === member.source && item.ref === member.ref));
  return {
    factions: ours ? factions.map((item) => (item.id === ours.id ? faction : item)) : [...factions, faction],
    participants: [...participants.map((item) => (isMember(item) ? inFaction(item, faction) : item)), ...joining.map((member) => inFaction(join(member, faction.side), faction))],
    id: faction.id,
  };
}
