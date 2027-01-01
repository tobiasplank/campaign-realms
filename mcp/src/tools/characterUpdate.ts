/**
 * `character_update` (plan 20261222_plan_assistant_reading_and_book_content.md,
 * step 6, decision D5): DM roles bring a campaign character to given values.
 *
 * What belongs to the sheet (scores, species, background, choices, story)
 * becomes a proposal that the character's player accepts or declines in the
 * app: DM roles never write a player's sections. Experience Points, coins,
 * items and hit points take the ways the app gives DM roles for them (ledger,
 * DM entry, play request) and count without a confirmation.
 *
 * The first call only answers with old and new values and a code; the call
 * with this code writes. The code holds the values that were read, so a
 * repeated call or a sheet that changed meanwhile never writes by accident.
 * What was written is noted for `character_undo` (characterUndo.ts).
 */
import { createHash } from 'node:crypto';
import type { Tool, ToolResult } from '../protocol';
import { campaignArg, choice, count, flag, InputError, objectArg, only, optionalId, text } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import type { TranslationDictionary } from '../../../src/i18n/en';
import { createRulesLabels, type RulesLabels } from '../../../src/components/character/labels';
import { changeTitle, describeChange, proposalSteps, sheetDifferences, stepBuilds } from '../../../src/components/character/proposalText';
import { setXpTotal } from '../../../src/lib/campaign/advancementStore';
import { STANDARD_COINS } from '../../../src/lib/campaign/currency';
import { fetchInventory, recordInventoryChanges } from '../../../src/lib/campaign/inventoryStore';
import { wizardRulesOptions } from '../../../src/lib/campaign/rules';
import { saveProposal } from '../../../src/lib/characters/proposals';
import { loadRunningEncounter } from '../../../src/lib/encounters/client';
import { deriveState } from '../../../src/lib/encounters/state';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { defaultConditionOf } from '../../../src/lib/items/carried';
import { playPatch, sendPlayRequest } from '../../../src/lib/play/requests';
import { currentHp, playLimits, setHitPointsByDm, setRestChoice, setSpentUses, spentUses, type CharacterPlayState } from '../../../src/lib/play/state';
import { resolvedAbilityScores, SCORE_MAX, SCORE_MIN } from '../../../src/lib/rules/srd521/abilities';
import { resolveBuild } from '../../../src/lib/rules/srd521/choices';
import { deriveCharacterSheet } from '../../../src/lib/rules/srd521/derive';
import { LIFESTYLES, LIMITS, PROFILE_FIELDS, STORY_FIELDS, type StoryField } from '../../../src/lib/rules/srd521/parse';
import { newItemId, PROPOSAL_LIMITS, parseProfilePatch, type BuildChange, type ProfilePatch, type ProposalItem } from '../../../src/lib/rules/srd521/proposals';
import { ALIGNMENTS, isTrainingRefKind, TRAINING_KINDS, TRAINING_WORDS, type AbilityScores, type ExtraTraining } from '../../../src/lib/rules/srd521/types';
import { ABILITIES } from '../../../src/lib/srd/schema';
import { clip, isInt, isObject, type PlainObject } from '../../../src/lib/validate';
import { loadOwnCharacter, loadSharedCharacter, ownCharacter, type LoadedCharacter } from '../characterSource';
import { optionList, planInventory, planRestChoices, planSheet, planUses, type InventoryPlan, type ItemRequest, type RestStep, type SheetPlan, type SheetRequest, type UseStep } from '../characterChange';
import { framed } from '../limits';
import type { OpenCampaign } from '../session';
import { STANDING_WAITS } from '../sheetText';
import { isCancelled } from '../cancel';
import { touched, type UndoRecord } from '../undo';
import { joinProposals, pointLines, storedProposal, type JoinedProposal, type ProposalWords, type StoredProposals, type WaitingProposal } from '../waitingProposal';
import { bonusOf } from './characters';
import { explain, requireDm, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const ITEMS_MAX = 40;
const PIECES_MAX = 10_000;
const COINS_MAX = 1_000_000;
const XP_MAX = 1_000_000;
const HP_MAX = 1000;
const VALUE_MAX = 200;
const REASON_MAX = 200;
/** What to use instead of a field this tool doesn't have */
const HINTS: Record<string, string> = {
  class: 'the class is changed on the character page.',
  level: 'the level follows the Experience Points ("xp") or is granted in the app.',
  name: 'the player renames the character in the app.',
  weapons: 'use "proficiencies": {"weapons": [...]} for a proficiency and "items" for the weapon itself.',
  languages: 'use "choices" for a language choice, "proficiencies" for one beyond it.',
  skills: 'use "choices" with the slot id from character_read, e.g. "class.skills".',
  spells: 'use "choices" with the slot ids of cantrips and spells from character_read.',
  age: 'use "details".',
  faith: 'use "details".',
  height: 'use "details".',
  weight: 'use "details".',
};

const KEYS = ['campaign', 'id', 'language', 'abilities', 'species', 'background', 'backgroundBonus', 'choices', 'story', 'alignment', 'details', 'proficiencies', 'uses', 'xp', 'hp', 'coins', 'items', 'message', 'confirm'] as const;

interface UpdateRequest {
  sheet: SheetRequest;
  xp: number | null;
  hp: number | null;
  /** What is left of limited uses, by key */
  uses: Record<string, number>;
  coins: Record<string, number>;
  items: ItemRequest[];
  message: string;
}

const wholeNumbers = (input: PlainObject, key: string, keys: readonly string[], min: number, max: number): Record<string, number> => {
  if (input[key] === undefined) return {};
  const value = objectArg(input, key);
  only(value, keys);
  for (const [name, number] of Object.entries(value)) if (!isInt(number, min, max)) throw new InputError(`"${key}.${name}" must be a whole number from ${min} to ${max}.`);
  return value as Record<string, number>;
};

function choicesOf(input: PlainObject): Record<string, string[]> {
  const value = objectArg(input, 'choices');
  return Object.fromEntries(
    Object.entries(value).map(([slot, picks]) => {
      if (!Array.isArray(picks) || picks.length > PROPOSAL_LIMITS.picks || !picks.every((pick): pick is string => typeof pick === 'string' && pick.trim() !== '' && pick.length <= VALUE_MAX)) {
        throw new InputError(`"choices.${slot}" must be a list of values, references or names.`);
      }
      return [slot, picks];
    }),
  );
}

/** Lists of proficiencies by kind; an empty list takes the added ones back */
function proficienciesOf(input: PlainObject): ExtraTraining {
  const value = objectArg(input, 'proficiencies');
  only(value, TRAINING_KINDS);
  if (Object.keys(value).length === 0) throw new InputError(`"proficiencies" needs at least one of ${TRAINING_KINDS.join(', ')}.`);
  return Object.fromEntries(
    Object.entries(value).map(([kind, refs]) => {
      if (!Array.isArray(refs) || refs.length > LIMITS.training || !refs.every((ref): ref is string => typeof ref === 'string' && ref.trim() !== '' && ref.length <= VALUE_MAX)) throw new InputError(`"proficiencies.${kind}" must be a list of at most ${LIMITS.training} references or names.`);
      return [kind, refs];
    }),
  );
}

function detailsOf(input: PlainObject): ProfilePatch {
  const value = objectArg(input, 'details');
  only(value, [...PROFILE_FIELDS, 'lifestyle']);
  const patch = parseProfilePatch(value);
  if (!patch) throw new InputError(`"details" takes short texts (at most ${LIMITS.profileField} characters) for ${PROFILE_FIELDS.join(', ')}, and "lifestyle" as one of ${LIFESTYLES.join(', ')}; an empty text clears a field. Numbers are given as text, e.g. "age": "120".`);
  return patch;
}

function itemsOf(input: PlainObject): ItemRequest[] {
  if (input.items === undefined) return [];
  if (!Array.isArray(input.items) || input.items.length > ITEMS_MAX) throw new InputError(`"items" must be a list of at most ${ITEMS_MAX} entries.`);
  return input.items.map((entry: unknown) => {
    if (!isObject(entry)) throw new InputError('Every entry of "items" must be an object with "item" and "quantity".');
    only(entry, ['item', 'quantity', 'freeText']);
    if (!isInt(entry.quantity, -PIECES_MAX, PIECES_MAX) || entry.quantity === 0) throw new InputError('"quantity" is a whole number: positive adds, negative takes away.');
    return { item: text(entry, 'item', VALUE_MAX), quantity: entry.quantity, ...(flag(entry, 'freeText') ? { freeText: true } : {}) };
  });
}

/** Strict reading of the arguments that say what changes */
export function updateRequest(input: PlainObject): UpdateRequest {
  const abilities = wholeNumbers(input, 'abilities', ABILITIES, SCORE_MIN, SCORE_MAX);
  if (input.abilities !== undefined && input.backgroundBonus !== undefined) throw new InputError('Final "abilities" already hold the background increase: give either "abilities" or "backgroundBonus".');
  const storyInput = input.story === undefined ? {} : objectArg(input, 'story');
  only(storyInput, STORY_FIELDS);
  const story = Object.fromEntries(Object.keys(storyInput).map((field) => [field, text(storyInput, field, LIMITS.storyField, false)])) as Partial<Record<StoryField, string>>;
  return {
    sheet: {
      ...(input.species === undefined ? {} : { species: text(input, 'species', VALUE_MAX) }),
      ...(input.background === undefined ? {} : { background: text(input, 'background', VALUE_MAX) }),
      ...(input.backgroundBonus === undefined ? {} : { backgroundBonus: bonusOf(objectArg(input, 'backgroundBonus')) }),
      ...(Object.keys(abilities).length > 0 ? { abilities: abilities as Partial<AbilityScores> } : {}),
      ...(input.choices === undefined ? {} : { choices: choicesOf(input) }),
      ...(Object.keys(story).length > 0 ? { story } : {}),
      ...(input.alignment === undefined ? {} : { alignment: choice(input, 'alignment', ALIGNMENTS) }),
      ...(input.details === undefined ? {} : { details: detailsOf(input) }),
      ...(input.proficiencies === undefined ? {} : { proficiencies: proficienciesOf(input) }),
    },
    xp: input.xp === undefined ? null : count(input, 'xp', XP_MAX),
    hp: input.hp === undefined ? null : count(input, 'hp', HP_MAX),
    uses: input.uses === undefined ? {} : wholeNumbers(input, 'uses', Object.keys(objectArg(input, 'uses')), 0, HP_MAX),
    coins: Object.fromEntries(Object.entries(wholeNumbers(input, 'coins', STANDARD_COINS, 0, COINS_MAX)).map(([coin, amount]) => [`srd:${coin}`, amount])),
    items: itemsOf(input),
    message: text(input, 'message', PROPOSAL_LIMITS.message, false),
  };
}

export interface UpdatePlan {
  sheet: SheetPlan;
  xp: { from: number | null; to: number } | null;
  hp: { from: number; to: number } | null;
  uses: UseStep[];
  /** Choices a Long Rest changes, stored in the play state */
  rest: RestStep[];
  inventory: InventoryPlan | null;
  message: string;
}

export const isEmptyPlan = (plan: UpdatePlan): boolean =>
  plan.sheet.changes.length === 0 && !plan.xp && !plan.hp && plan.uses.length === 0 && plan.rest.length === 0 && !(plan.inventory && (plan.inventory.items.length > 0 || Object.keys(plan.inventory.coins).length > 0));

/** Code of a plan: character, message, new values, the values they replace and the revision of the stored proposal */
export const planCode = (characterId: string, plan: UpdatePlan, waitingRevision = 0): string =>
  createHash('sha256')
    .update(JSON.stringify([characterId, plan.sheet.before, plan.sheet.changes, plan.xp, plan.hp, plan.uses, plan.rest.map((step) => [step.slot.id, step.before, step.after]), plan.inventory && [plan.inventory.coins, plan.inventory.coinsBefore, plan.inventory.items, plan.inventory.steps], plan.message, waitingRevision]))
    .digest('hex')
    .slice(0, 10);

/** What the request changes on this character; throws a readable error where it can't */
export function planUpdate(character: LoadedCharacter, request: UpdateRequest, labels: readonly RulesLabels[]): UpdatePlan {
  const { content, holdings, rules, section, standing } = character;
  const touchesBuild = Object.keys(request.sheet).some((key) => key !== 'story' && key !== 'details') || Object.keys(request.uses).length > 0;
  if (touchesBuild && character.missing.includes('content')) throw new Error('The campaign\'s own content could not be loaded, so the sheet cannot be changed safely. Try again later.');
  const { steps: rest, others } = planRestChoices(section.build, character.play, content, request.sheet.choices ?? {}, labels, character.sheetRevision);
  const sheet = planSheet(section.build, content, { ...request.sheet, ...(request.sheet.choices ? { choices: others } : {}) }, labels, character.story, rules ? wizardRulesOptions(rules) : {});

  let xp: UpdatePlan['xp'] = null;
  if (request.xp !== null) {
    if (!rules) throw new Error('The campaign\'s rules could not be loaded, so Experience Points cannot be set. Try again later.');
    if (rules.advancement === 'free') throw new Error('This campaign counts no Experience Points (characters level freely). A DM can change this in the campaign settings.');
    if (character.standingWaits) throw new Error(`The Experience Points can't be changed: ${STANDING_WAITS[character.standingWaits]}.`);
    if (rules.advancement === 'milestone') throw new Error('This campaign advances by milestones, so Experience Points would change nothing. A DM grants the next level on the character\'s sheet in the app.');
    if (!standing) throw new Error('The Experience Points could not be loaded. Try again later.');
    if (standing.xp !== request.xp) xp = { from: standing.xp, to: request.xp };
  }

  let inventory: InventoryPlan | null = null;
  if (request.items.length > 0 || Object.keys(request.coins).length > 0) {
    if (!character.ledger || !holdings || character.missing.includes('inventory')) throw new Error('The inventory could not be loaded, so coins and items cannot be changed. Try again later.');
    if (Object.keys(request.coins).length > 0 && deriveCharacterSheet(sheet.before, content).equipment.coins !== deriveCharacterSheet(sheet.after, content).equipment.coins) {
      throw new InputError('This change also alters the starting coins of the character, so totals set now would be wrong once the player accepts. Set "coins" in a second call after that.');
    }
    inventory = planInventory(holdings, content, request.coins, request.items, defaultConditionOf(character.ledger.conditions));
  }

  const touchesPlay = request.hp !== null || Object.keys(request.uses).length > 0 || rest.length > 0;
  const { play } = character;
  if (touchesPlay && (!play || !character.playKey)) throw new Error('Hit points, limited uses and the lineage cantrip of this character cannot be set yet: its player must open the finished sheet once in the app.');
  const limits = playLimits(character.sheet, content, character.sheetRevision);
  const uses = play ? planUses(limits.uses, (key) => (limits.uses.find((use) => use.key === key)?.max ?? 0) - spentUses(play, key), request.uses) : [];
  let hp: UpdatePlan['hp'] = null;
  if (request.hp !== null && play) {
    if (request.hp > limits.maxHp) throw new InputError(`"hp" cannot be above the maximum of ${limits.maxHp} hit points the sheet has now. When the change raises the maximum, set the hit points after the player accepted it.`);
    const from = currentHp(play, limits);
    if (from !== request.hp) hp = { from, to: request.hp };
  }
  return { sheet, xp, hp, uses, rest, inventory, message: request.message };
}

interface Words {
  dictionary: TranslationDictionary;
  labels: RulesLabels;
  lang: Locale;
}

/** Proposals of the assistant never name a companion */
const changeTexts = ({ dictionary, labels, lang }: Words) => ({ dictionary, labels, lang, creatureName: (creature: string) => creature });

/** The points of the proposal; without words of their own, so the player reads their titles in the app's language */
export const proposalItems = (plan: SheetPlan, random: () => number = Math.random): ProposalItem[] =>
  plan.changes.map((change) => ({ id: newItemId(random), label: '', change, comment: '' }));

/** What stands on the sheet now in place of a change, as the same kind of line */
function formerText(change: BuildChange, step: ReturnType<typeof proposalSteps>[number], character: LoadedCharacter, words: Words): string {
  const before = step.before;
  switch (change.kind) {
    case 'field':
      return words.labels.entry(change.field, before[change.field]) || 'nothing chosen';
    case 'choice': {
      const picks = before.choices[change.slotId] ?? [];
      return picks.length > 0 ? describeChange({ kind: 'choice', slotId: change.slotId, picks }, stepBuilds(step, character.content).reverse(), changeTexts(words)) : 'nothing chosen';
    }
    case 'abilities': {
      // The scores on the sheet now: a new background in the same plan has already dropped its increases
      const scores = resolvedAbilityScores(resolveBuild(character.section.build, character.content));
      return ABILITIES.map((ability) => `${words.labels.abilityShort(ability)} ${scores[ability]}`).join(', ');
    }
    case 'background-bonus':
      return Object.keys(before.backgroundBonus).length > 0 ? describeChange({ kind: 'background-bonus', bonus: before.backgroundBonus }, [], changeTexts(words)) : 'nothing chosen';
    case 'alignment':
      return before.alignment ? words.dictionary.rules.alignments[before.alignment] : 'nothing chosen';
    case 'training':
      if (Object.keys(change.training).every((kind) => !before.training?.[kind as keyof ExtraTraining]?.length)) return 'nothing added by a DM';
      return describeChange({ kind: 'training', training: Object.fromEntries(Object.keys(change.training).map((kind) => [kind, before.training?.[kind as keyof ExtraTraining] ?? []])) }, [], changeTexts(words));
    case 'profile':
      return character.story
        ? describeChange({ kind: 'profile', profile: Object.fromEntries(Object.keys(change.profile).map((field) => [field, character.story?.profile?.[field as keyof ProfilePatch] ?? ''])) }, [], changeTexts(words))
        : '(not shared with you, the player sees it beside your values)';
    case 'story':
      return character.story ? character.story.fields[change.field] || '(empty)' : '(not shared with you, the player sees it beside your text)';
    default:
      return '';
  }
}

/** Old and new values of the whole plan, for the user to check */
export function planText(plan: UpdatePlan, character: LoadedCharacter, words: Words): string {
  const { labels } = words;
  const lines: string[] = [`# ${character.card?.name ?? character.id}`];
  const { sheet, inventory } = plan;
  if (sheet.changes.length > 0) {
    lines.push('', '## Proposal the player accepts or declines');
    for (const step of proposalSteps(sheet.before, proposalItems(sheet))) {
      const { change } = step.item;
      const slot = change.kind === 'choice' ? ` [${change.slotId}]` : '';
      const now = change.kind === 'story' ? change.text || '(empty)' : describeChange(change, stepBuilds(step, character.content), changeTexts(words));
      const field = change.kind === 'story' ? ` (${change.field})` : '';
      lines.push(`- ${changeTitle(step, character.content, labels, words.dictionary)}${slot}${field}`, `  before: ${formerText(change, step, character, words)}`, `  after: ${now}`);
      if (change.kind === 'choice' && character.play?.restChoices?.[change.slotId]) lines.push('  note: the player changed this choice after a rest. What is new here counts once the player accepts; the other changes after the rest stay while there is room.');
    }
    const effects = sheetDifferences(deriveCharacterSheet(sheet.before, character.content), deriveCharacterSheet(sheet.after, character.content), labels, words.dictionary);
    if (effects.length > 0) lines.push('', '## What this does to the sheet (without worn items)', ...effects.map((row) => `- ${row.label}: ${row.before} -> ${row.after}`));
    if (sheet.open.length > 0) {
      const resolved = resolveBuild(sheet.after, character.content);
      lines.push('', '## Choices still open afterwards (name them in "choices" or leave them to the player)', ...sheet.open.map((slot) => `- ${slot.id} (${labels.slotTitle(slot)}), ${slot.count - (resolved.picks.get(slot.id)?.length ?? 0)} of ${slot.count} open: ${optionList(slot, resolved, labels)}`));
    }
  }
  const direct: string[] = [];
  if (plan.xp) direct.push(`- Experience Points: ${plan.xp.from ?? 'none'} -> ${plan.xp.to}`);
  if (plan.hp) {
    direct.push(`- Hit points now: ${plan.hp.from} -> ${plan.hp.to}`);
    if (sheet.changes.length > 0 && deriveCharacterSheet(sheet.before, character.content).hitPoints.max !== deriveCharacterSheet(sheet.after, character.content).hitPoints.max) {
      direct.push('  note: the maximum changes once the player accepts, and the current hit points move with it.');
    }
  }
  for (const step of plan.uses) direct.push(`- ${labels.text(step.name) || step.key} [${step.key}]: ${step.before} -> ${step.after} of ${step.max} left`);
  for (const step of plan.rest) {
    const show = (picks: readonly string[]) => picks.map((ref) => `${labels.entry('spell', ref)} [${ref}]`).join(', ') || 'nothing chosen';
    direct.push(`- ${labels.slotTitle(step.slot)} [${step.slot.id}]: ${show(step.before)} -> ${show(step.after)}`);
  }
  if (inventory) {
    for (const [coin, change] of Object.entries(inventory.coins)) direct.push(`- ${coin.replace(/^srd:/, '')}: ${inventory.coinsBefore[coin] ?? 0} -> ${(inventory.coinsBefore[coin] ?? 0) + change}`);
    for (const step of inventory.steps) direct.push(`- ${step.free ? `${step.line} (free text)` : `${labels.entry('item', step.line)} [${step.line}]`}: ${step.before} -> ${step.after}`);
  }
  if (direct.length > 0) lines.push('', '## Counts at once, without a confirmation by the player', ...direct);
  return lines.join('\n');
}

/** The play state with hit points, limited uses and rest choices of the plan */
export function playAfter(play: CharacterPlayState, plan: Pick<UpdatePlan, 'hp' | 'uses' | 'rest'>, character: Pick<LoadedCharacter, 'sheet' | 'content' | 'sheetRevision'>): CharacterPlayState {
  const limits = playLimits(character.sheet, character.content, character.sheetRevision);
  let next = plan.hp ? setHitPointsByDm(play, limits, { hp: plan.hp.to }) : play;
  for (const step of plan.uses) next = setSpentUses(next, limits, step.key, step.max - step.after);
  for (const step of plan.rest) next = setRestChoice(next, step.slot.id, step.override, step.base);
  return next;
}

/** True while the character takes part in the fight that runs now */
export async function isFighting(open: OpenCampaign, characterId: string): Promise<boolean> {
  if (!open.summary.modules.encounters) return false;
  const loaded = await loadRunningEncounter(open.summary.id, open.identity);
  if (!loaded.encounter) return false;
  return deriveState(loaded.events, loaded.authority).combatants.some((combatant) => combatant.characterId === characterId);
}

/** What happens to the proposal that waits already, for the user to check */
function joinedText(waiting: WaitingProposal, joined: JoinedProposal | null, words: ProposalWords): string {
  const lines = ['', '', '## A proposal waits on this character already'];
  if (waiting.status === 'draft') lines.push('A DM began it and has not sent it yet; it goes to the player together with this change.');
  if (!waiting.proposal) lines.push('It was encrypted for a former DM key and cannot be read any more. This change REPLACES it, and its points are lost. Tell the user.');
  else if (!joined) lines.push('It holds every point of this change already.');
  else {
    if (joined.replaced.length > 0) lines.push('Points this change replaces (tell the user):', ...pointLines(joined.replaced, words));
    if (joined.kept.length > 0) lines.push('Points that stay in it:', ...pointLines(joined.kept, words));
  }
  return lines.join('\n');
}

/** Writes the plan in order; a failure says what was written before it. Every part is noted for the undo before it is sent. */
async function write(plan: UpdatePlan, stored: StoredProposals, joined: JoinedProposal | null, character: LoadedCharacter, open: OpenCampaign, record: UndoRecord): Promise<string[]> {
  const { id } = character;
  const campaignId = open.summary.id;
  const done: string[] = [];
  const reason = clip(plan.message.split('\n')[0] ?? '', REASON_MAX);
  const steps: { what: string; run: () => Promise<unknown> }[] = [];
  if (joined) {
    steps.push({
      what: `a proposal with ${plan.sheet.changes.length} ${plan.sheet.changes.length === 1 ? 'point' : 'points'}, which the player accepts or declines on the character page`,
      run: async () => {
        const { response, key, waiting } = stored;
        record.proposal = { revision: (response.proposal?.revision ?? 0) + 1, former: waiting };
        // Stored only over the revision the user saw; anything newer is a conflict
        await saveProposal(response, { characterId: id, campaignId }, open.keys, open.identity, joined.proposal, 'sent', key);
      },
    });
  }
  const { xp, hp, inventory } = plan;
  const { rules, play, playKey } = character;
  if (xp && rules) {
    steps.push({
      what: `Experience Points (${xp.to})`,
      run: async () => {
        const change = { from: xp.from ?? 0, to: xp.to, done: false };
        record.xp = change;
        await setXpTotal({ campaignId, characterId: id, ownerId: character.ownerId, level: character.section.build.level, rules, total: xp.to, reason }, open.keys, open.identity);
        change.done = true;
      },
    });
  }
  if (inventory && (inventory.items.length > 0 || Object.keys(inventory.coins).length > 0)) {
    steps.push({
      what: 'coins and items',
      run: async () => {
        record.inventory = { id: uuidV7(), coins: inventory.coins, items: inventory.items };
        await recordInventoryChanges(campaignId, open.keys, open.identity, await fetchInventory(campaignId, [id]), [{ ...record.inventory, characterId: id, reason }], null);
      },
    });
  }
  const live = [...(hp ? [`hit points (${hp.to})`] : []), ...plan.uses.map((step) => `${step.key} (${step.after} of ${step.max} left)`), ...plan.rest.map((step) => `the cantrip of the lineage (${step.after.join(', ')})`)];
  if (live.length > 0 && play && playKey) {
    steps.push({
      what: `${live.join(', ')}; the player's app takes this over when it is open`,
      run: () => {
        record.play = { before: play, after: playAfter(play, plan, character) };
        const { patch, merge } = playPatch(play, record.play.after);
        return sendPlayRequest(playKey.key, id, playKey.keyVersion, { kind: 'change', patch, ...(Object.keys(merge).length > 0 ? { merge } : {}), at: Date.now() });
      },
    });
  }
  for (const step of steps) {
    try {
      await step.run();
      done.push(step.what);
    } catch (err) {
      throw new Error(`Could not write ${step.what}: ${explain(err)} ${done.length > 0 ? `Already written: ${done.join('; ')}.` : 'Nothing was written.'} Read the character again before another try${done.length > 0 ? ', or take it back with character_undo' : ''}.`, { cause: err });
    }
  }
  return done;
}

export function characterUpdateTools({ session }: ToolContext): Tool[] {
  return [
    {
      name: 'character_update',
      title: 'Change a campaign character',
      description:
        'DM roles: brings a character of the campaign to given values. Sheet values (final ability scores, species, background, choices such as skills, languages, feats, masteries, lineage, class options, cantrips and spells, story fields, alignment, details such as age or faith, single proficiencies beyond class and background) become one proposal that the character\'s player accepts or declines in the app; Experience Points, hit points, limited uses (what is left), the replaceable cantrip of a lineage, coins and items count at once. Read the character first (character_read shows the slot ids of all choices, the coins and items) and find references with character_options. Leave out what stays. The first call writes nothing: it answers with old and new values, problems and a code. Show the user these values; after they agreed, call again with the same arguments and "confirm" set to the code. A proposal that already waits, also one of another DM, never blocks: the new points join it, and the first answer names those they replace. Class, level and approval stay in the app. When the user cancels this call or wants the change back, character_undo takes back what was written.',
      inputSchema: {
        type: 'object',
        properties: {
          campaign: { type: 'string', description: 'Campaign id from list_campaigns.' },
          id: { type: 'string', description: 'Character id from campaign_roster or character_list.' },
          abilities: {
            type: 'object',
            description: 'Final scores as they stand on the sheet, background, species and feats included; abilities left out keep their score. The sheet marks them as entered manually.',
            properties: Object.fromEntries(ABILITIES.map((ability) => [ability, { type: 'integer', minimum: SCORE_MIN, maximum: SCORE_MAX }])),
            additionalProperties: false,
          },
          species: { type: 'string', description: 'Reference or name. The choices of the former species are dropped.' },
          background: { type: 'string', description: 'Reference or name. The choices and increases of the former background are dropped.' },
          backgroundBonus: { type: 'object', description: '+2 and +1, or +1 to three abilities the background allows; not together with "abilities".', properties: Object.fromEntries(ABILITIES.map((ability) => [ability, { type: 'integer', enum: [1, 2] }])), additionalProperties: false },
          choices: {
            type: 'object',
            description: 'Whole choices by slot id (character_read), e.g. {"class.skills": ["stealth", "Arcana"]}. Each list replaces all picks of that choice; an empty list opens it again. Values are stored values, references, slugs or names. The cantrip a High Elf may replace after a Long Rest has the id "species.option.<trait>.cantrip", counts at once and takes only spells whose classes hold the Wizard.',
            additionalProperties: { type: 'array', items: { type: 'string' } },
          },
          story: { type: 'object', description: 'New texts of story fields; each replaces the whole field.', properties: Object.fromEntries(STORY_FIELDS.map((field) => [field, { type: 'string', maxLength: LIMITS.storyField }])), additionalProperties: false },
          alignment: { type: 'string', enum: [...ALIGNMENTS] },
          details: {
            type: 'object',
            description: 'Short facts below the story, as text ("age": "120"); fields left out stay, an empty text clears one.',
            properties: { ...Object.fromEntries(PROFILE_FIELDS.map((field) => [field, { type: 'string', maxLength: LIMITS.profileField }])), lifestyle: { type: 'string', enum: [...LIFESTYLES, ''] } },
            additionalProperties: false,
          },
          proficiencies: {
            type: 'object',
            description: 'Proficiencies of any kind the DM grants beyond class, species, background and feats: "weapons" (single ones), "tools" and "languages" by reference or name, "weaponCategories" (simple, martial), "armor" (light, medium, heavy, shield), "skills" and "expertise" (skill keys as character_read shows them; expertise needs the proficiency too), "saves" (str, dex, con, int, wis, cha). Each list named replaces all added ones of its kind, an empty list takes them back. What the class, species or background lets the player pick goes through "choices".',
            properties: Object.fromEntries(TRAINING_KINDS.map((kind) => [kind, { type: 'array', maxItems: LIMITS.training, items: isTrainingRefKind(kind) ? { type: 'string' } : { type: 'string', enum: [...TRAINING_WORDS[kind]] } }])),
            additionalProperties: false,
          },
          uses: { type: 'object', description: 'How many of a limited use are LEFT, by the key in character_read, e.g. {"lay-on-hands": 0}. The last part of a long key is enough ("breath-weapon").', additionalProperties: { type: 'integer', minimum: 0 } },
          xp: { type: 'integer', minimum: 0, description: 'Experience Points as a total.' },
          hp: { type: 'integer', minimum: 0, description: 'Current hit points, not above the maximum.' },
          coins: { type: 'object', description: 'Coins as totals, e.g. {"gp": 25}; kinds left out stay.', properties: Object.fromEntries(STANDARD_COINS.map((coin) => [coin, { type: 'integer', minimum: 0 }])), additionalProperties: false },
          items: {
            type: 'array',
            maxItems: ITEMS_MAX,
            description: 'Pieces to add or take away.',
            items: {
              type: 'object',
              properties: {
                item: { type: 'string', description: 'Reference or name of an SRD or campaign item.' },
                quantity: { type: 'integer', description: 'Positive adds, negative takes away.' },
                freeText: { type: 'boolean', description: 'A line without rules values, e.g. "Torn map".' },
              },
              required: ['item', 'quantity'],
              additionalProperties: false,
            },
          },
          message: { type: 'string', maxLength: PROPOSAL_LIMITS.message, description: 'Message to the player, in their language; its first line is also the reason of XP and inventory entries.' },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of the names in this answer. The player always reads the proposal in their own. Default en.' },
          confirm: { type: 'string', description: 'The code of the first answer, after the user agreed.' },
        },
        required: ['campaign', 'id'],
        additionalProperties: false,
      },
      writes: (input) => (input.confirm === undefined ? 0 : 5),
      async call(input) {
        only(input, KEYS, HINTS);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        if (!id) throw new InputError('"id" must be a character id from campaign_roster or character_list.');
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        const confirm = text(input, 'confirm', 20, false);
        const request = updateRequest(input);
        // Noted before anything is loaded: an undo that follows a cancelled call must never reach the change before it
        let settle = () => {};
        const record: UndoRecord = { campaign: publicId, characterId: id, settled: new Promise((resolve) => (settle = resolve)) };
        if (confirm) session.undo.add(record);
        const refuse = (message: string): ToolResult => {
          session.undo.drop(record);
          return fail(message);
        };
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const own = await ownCharacter(id);
          if (own && own.campaignId !== open.summary.id) return refuse('This character does not play in this campaign.');
          const character = own ? await loadOwnCharacter(session, own, lang) : await loadSharedCharacter(open, id, lang);
          const other: Locale = lang === 'en' ? 'de' : 'en';
          const [dictionary, otherDictionary] = await Promise.all([loadTranslations(lang), loadTranslations(other)]);
          const words: Words = { dictionary, labels: character.labels, lang };
          const plan = planUpdate(character, request, [character.labels, createRulesLabels(otherDictionary, other, character.content, character.section.references)]);
          if (isEmptyPlan(plan)) {
            session.undo.drop(record);
            return { text: 'Nothing to change: the character already has these values.' };
          }
          if (plan.sheet.problems.length > 0) {
            // The rules allow no manual scores for new characters; a DM who sets them decides that here
            const blocking = plan.sheet.problems.filter((issue) => issue.code !== 'abilities.method-not-allowed');
            if (blocking.length > 0) return refuse(`Nothing was written. The change breaks rules of the sheet:\n${blocking.map((issue) => `- ${issue.path}: ${character.labels.issue(issue)}`).join('\n')}`);
          }
          const stored = await storedProposal(open, id);
          const { waiting } = stored;
          const joined = plan.sheet.changes.length > 0 ? joinProposals(waiting?.proposal ?? null, proposalItems(plan.sheet), plan.message) : null;
          const onlySheet = isEmptyPlan({ ...plan, sheet: { ...plan.sheet, changes: [] } });
          if (plan.sheet.changes.length > 0 && !joined && onlySheet) {
            session.undo.drop(record);
            return { text: 'Nothing to write: a proposal with these points already waits for the player.' };
          }
          if (plan.hp && (await isFighting(open, id))) return refuse('The character is in the running fight, where hit points belong to the fight. Set them there in the app or after the fight.');
          // A waiting proposal that changes in between makes the code void
          const code = planCode(id, plan, joined ? (stored.response.proposal?.revision ?? 0) : 0);
          const about = { build: character.section.build, content: character.content, ...words };
          const values = framed(`${planText(plan, character, words)}${waiting && plan.sheet.changes.length > 0 ? joinedText(waiting, joined, about) : ''}`);
          if (!confirm) return { text: `${values}\n\nNothing was written yet. Show the user these values. When they agree, call character_update again with the same arguments and "confirm": "${code}".` };
          if (confirm !== code) return refuse(`Nothing was written: the code does not fit these arguments, or the character changed since. The values now:\n${values}\n\nShow them to the user again; the new code is "${code}".`);
          const done = await write(plan, stored, joined, character, open, record);
          return { text: `Written: ${done.join('; ')}. character_undo takes this back in one step.` };
        } catch (err) {
          // Failed before anything was sent; after a cancelled call the note stays, so the undo stops at it
          if (!isCancelled() && !touched(record)) session.undo.drop(record);
          return fail(explain(err));
        } finally {
          settle();
        }
      },
    },
  ];
}
