/**
 * What the encounters pages share (phase P5; split from EncountersApp.tsx, fix
 * plan documentation/20261223_audit_2a_fixplan.md, S9): the props of the
 * island, the addresses of its pages and what the reader sees of a fight that
 * ended.
 */
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import { withTitle } from '../../lib/encounters/note';
import type { OpenNote } from '../../lib/encounters/notes';
import type { LootMode } from '../../lib/encounters/prepared';
import type { PursuitRules } from '../../lib/encounters/pursuitRules';
import type { HistoryKeep, ReactionSeconds } from '../../lib/encounters/settings';
import type { EncounterState } from '../../lib/encounters/state';
import type { ContentSource } from '../../lib/rules/srd521/content';
import type { FightHistory as PastFights } from './useFightReports';

export interface EncountersAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  /** `/campaigns/<public_id>`, for the fight, list and distribution pages */
  campaignBase: string;
  /** 'list': prepared encounters and the end screen; 'fight': the running fight (S1); 'history': ended fights (S1b) */
  view: 'list' | 'fight' | 'history';
  isDm: boolean;
  records: CampaignCharacterRecord[];
  /** The reader's own characters in this campaign */
  ownRecords: CharacterRecord[];
  /** SRD rules content for deriving the character sheets */
  sources: ContentSource[];
  /** Address of the SRD stat blocks, for DM roles (src/lib/companions/creatures.ts) */
  statBlocksFile: string | null;
  /** The campaign advances by XP: the wizard shows XP and overrides */
  xpUsed: boolean;
  /** Loot mode of encounters saved before P8.3 without their own (the campaign's former option) */
  lootMode: LootMode;
  /** Seconds players have to answer a reaction prompt, 0 for none (module options, G5) */
  reactionSeconds: ReactionSeconds;
  /** Reports of ended fights the campaign keeps (module options, S1b) */
  history: HistoryKeep;
  /** The campaign's numbers for pursuits (house rule) */
  pursuitRules: PursuitRules;
  /** DM roles may roll hidden in a fight (S3; DM roles switch it in the fight) */
  hiddenRolls: boolean;
  /** The campaign uses maps: DM roles can put a fight on one */
  maps: boolean;
}

/** The characters of the page, which stay up to date while it is open (LiveCharacters.tsx) */
export type HeldCharacters = Pick<EncountersAppProps, 'records' | 'ownRecords'>;

/** Props of a page once the reader's identity is open */
export type OpenEncountersProps = EncountersAppProps & { identity: Identity; dictionary: TranslationDictionary };

/** The encounter the wizard is open for (`?encounter=`) */
export const ENCOUNTER_PARAM = 'encounter';

export const fightHref = (base: string) => `${base}/fight`;
export const listHref = (base: string) => `${base}/encounters`;
export const historyHref = (base: string) => `${base}/encounters/history`;
/** The distribution, empty or with the loot the page before left for it */
export const handOutHref = (base: string) => `${base}/players/distribute`;
export const lootHref = (base: string) => `${handOutHref(base)}?loot=1`;

/** The report of the fight that just ended, once stored: DM roles may have changed title and result since. Until then the note of the open fight counts */
export function withReport(state: EncounterState | null, history: PastFights | null, notes: ReadonlyMap<string, OpenNote> | null, encounterId: string | undefined) {
  const report = encounterId ? history?.reports.get(encounterId)?.report : undefined;
  const open = encounterId ? notes?.get(encounterId)?.note : undefined;
  if (state && !report && open) return { state: withTitle(state, open), note: open.note, changed: open.title !== undefined };
  return { state: state && report ? { ...state, title: report.title, result: report.result } : state, note: report?.note, changed: report?.edited !== undefined };
}
