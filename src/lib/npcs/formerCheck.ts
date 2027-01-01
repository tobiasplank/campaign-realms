/**
 * Checks NPC values a former member left and vouches for those that are
 * possible, without asking the DM whose browser does it (decided 2027-01-01,
 * plan documentation/20261225_plan_account_deletion.md, section 9).
 *
 * The limit of this, accepted for NPC values only: within the 30 days the
 * author's real signature is checked, as ever. Afterwards only the server's
 * note of that check and the encryption speak for a row. Until this check a
 * DM looked at the values then; now nobody does. Somebody who held the server
 * AND a key of the campaign could slip in values that keep to the rules.
 * Impossible ones still wait for a DM. Therefore nothing else may be taken
 * this way: inventory entries, coins, Experience Points, levels, texts and
 * all other content keep the DM's own word (`vouchFor` from a button).
 *
 * Parsing has already refused what no sheet can hold; what is checked here
 * is whether the values fit together. Homebrew alone is no reason to ask.
 */
import type { CampaignKeys } from '../campaign/keys';
import { commonerContentSources } from '../campaignContent/characterContent';
import { loadCampaignLibrary } from '../campaignContent/library';
import { vouchFor } from '../closing/confirm';
import { mayUse, type FormerMark } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { createRulesContent, type RulesContent } from '../rules/srd521/content';
import { rangeOfDice } from '../rules/srd521/monsters';
import type { CharacterSheetSection } from '../rules/srd521/parse';
import type { CharacterBuild, Issue } from '../rules/srd521/types';
import { validateCharacterBuild } from '../rules/srd521/validate';
import type { NpcBlock } from '../srd/schema';
import { loadWizardSources } from '../srd/wizardSources';
import { openNpcSection, openNpcSectionWith } from './client';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet } from './statBlock';
import type { NpcListResponse, NpcRecord } from './wire';

export interface HitPointDoubt {
  average: number;
  formula: string;
  min: number;
  max: number;
}

/** What doesn't keep to the rules; the content and sheet name it */
export type NpcDoubts = { kind: 'statblock'; hitPoints: HitPointDoubt | null } | { kind: 'build'; issues: Issue[]; sheet: CharacterSheetSection; content: RulesContent };

const OWN_CONTENT = 'campaign:';
const isOwn = (value: unknown): boolean => typeof value === 'string' && value.startsWith(OWN_CONTENT);
const ownMissing = ({ code, params }: Issue): boolean => (code === 'content.unknown' && isOwn(params?.ref)) || (code === 'choice.invalid' && isOwn(params?.value));
/** What holds whatever a class or feat of the campaign says */
const ALWAYS_HOLDS = /^(?:level\.out-of-range$|abilities\.(?!above-maximum))/;

/** Hit points no roll of the stat block's own Hit Dice gives */
export function blockDoubt({ hitPoints: { average, formula } }: Pick<NpcBlock, 'hitPoints'>): HitPointDoubt | null {
  const range = rangeOfDice(formula);
  return range && (average < range.min || average > range.max) ? { average, formula, ...range } : null;
}

/** What breaks the rules. Where homebrew can't be read, only what it can't change counts */
export function buildDoubts(build: CharacterBuild, content: RulesContent): Issue[] {
  const errors = validateCharacterBuild(build, content).filter(({ severity }) => severity === 'error');
  const known = errors.filter((issue) => !ownMissing(issue));
  return known.length === errors.length ? errors : known.filter(({ code }) => ALWAYS_HOLDS.test(code));
}

/** Unlike in a fight, a failed load is an error here: nothing counts as checked against half of the rules */
async function rulesOf(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<RulesContent> {
  const [sources, library] = await Promise.all([loadWizardSources(), loadCampaignLibrary(campaignId, keys, identity)]);
  return createRulesContent(commonerContentSources(sources, library.ruleset.manifest, library.entries, new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]))));
}

type Marked = { former?: FormerMark };
/** `waiting`: hashes of the sections that opened and nobody stands for */
type Checked = { doubts: NpcDoubts; waiting: string[] };

/** null when a section can't be opened: then there is nothing to vouch for */
async function check(record: NpcRecord, list: NpcListResponse, keys: CampaignKeys, identity: Identity, rules: () => Promise<RulesContent>): Promise<Checked | null> {
  const waitingOf = (...parts: readonly Marked[]) => parts.flatMap((part) => (mayUse(part) ? [] : (part.former?.seen ?? [])));
  if (record.settings.combat === 'statblock') {
    const [sheet, play] = await Promise.all([openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity), openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity)]);
    if (!sheet.ok || (!play.ok && play.reason !== 'missing')) return null;
    return { doubts: { kind: 'statblock', hitPoints: mayUse(sheet) ? null : blockDoubt(sheet.value.statBlock) }, waiting: waitingOf(sheet, ...(play.ok ? [play] : [])) };
  }
  if (record.settings.combat !== 'build') return null;
  const [sheet, play] = await Promise.all([openNpcSection(record, 'sheet', list, keys, identity), openNpcSection(record, 'state', list, keys, identity)]);
  if (!sheet.ok || (!play.ok && play.reason !== 'missing')) return null;
  const content = await rules();
  return { doubts: { kind: 'build', issues: mayUse(sheet) ? [] : buildDoubts(sheet.value.build, content), sheet: sheet.value, content }, waiting: waitingOf(sheet, ...(play.ok ? [play] : [])) };
}

const isPossible = (doubts: NpcDoubts): boolean => (doubts.kind === 'statblock' ? doubts.hitPoints === null : doubts.issues.length === 0);

function once<T>(load: () => Promise<T>): () => Promise<T> {
  let running: Promise<T> | null = null;
  return () => (running ??= load());
}

/** Vouches for the sheets and play states of these NPCs that are possible; true when it did for one */
export async function takePossibleValues(campaignId: string, records: readonly NpcRecord[], list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  const rules = once(() => rulesOf(campaignId, keys, identity));
  let taken = false;
  // One by one: the texts of an NPC stay open and would crowd out the values of others in one answer
  for (const record of records) {
    try {
      const checked = await check(record, list, keys, identity, rules);
      if (!checked || checked.waiting.length === 0 || !isPossible(checked.doubts)) continue;
      await vouchFor(campaignId, checked.waiting.map((seen) => ({ id: record.id, seen })));
      taken = true;
    } catch (err) {
      console.error('[npc] Taking the values of a former member failed:', err instanceof Error ? err.name : 'unknown');
    }
  }
  return taken;
}

/** What keeps the values of these NPCs waiting, by NPC; those without a doubt are left out */
export async function npcDoubts(campaignId: string, records: readonly NpcRecord[], list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<Map<string, NpcDoubts>> {
  const rules = once(() => rulesOf(campaignId, keys, identity));
  const found = new Map<string, NpcDoubts>();
  for (const record of records) {
    const checked = await check(record, list, keys, identity, rules);
    if (checked && !isPossible(checked.doubts)) found.set(record.id, checked.doubts);
  }
  return found;
}
