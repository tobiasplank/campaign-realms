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
import { fetchProposal, openProposalAsDm, saveProposal } from '../../../src/lib/characters/proposals';
import { loadRunningEncounter } from '../../../src/lib/encounters/client';
import { deriveState } from '../../../src/lib/encounters/state';
import { uuidV7 } from '../../../src/lib/crypto/campaignContent';
import { defaultConditionOf } from '../../../src/lib/items/carried';
import { playPatch, sendPlayRequest } from '../../../src/lib/play/requests';
import { currentHp, playLimits, setHitPointsByDm } from '../../../src/lib/play/state';
import { resolvedAbilityScores, SCORE_MAX, SCORE_MIN } from '../../../src/lib/rules/srd521/abilities';
import { resolveBuild } from '../../../src/lib/rules/srd521/choices';
import { deriveCharacterSheet } from '../../../src/lib/rules/srd521/derive';
import { LIMITS, STORY_FIELDS, type StoryField } from '../../../src/lib/rules/srd521/parse';
import { newItemId, PROPOSAL_LIMITS, PROPOSAL_VERSION, type BuildChange, type ProposalItem } from '../../../src/lib/rules/srd521/proposals';
import type { AbilityScores } from '../../../src/lib/rules/srd521/types';
import { ABILITIES } from '../../../src/lib/srd/schema';
import { clip, isInt, isObject, type PlainObject } from '../../../src/lib/validate';
import { loadOwnCharacter, loadSharedCharacter, ownCharacter, type LoadedCharacter } from '../characterSource';
import { optionList, planInventory, planSheet, type InventoryPlan, type ItemRequest, type SheetPlan, type SheetRequest } from '../characterChange';
import { framed } from '../limits';
import type { OpenCampaign } from '../session';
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
const KEYS = ['campaign', 'id', 'language', 'abilities', 'species', 'background', 'backgroundBonus', 'choices', 'story', 'xp', 'hp', 'coins', 'items', 'message', 'confirm'] as const;

interface UpdateRequest {
  sheet: SheetRequest;
  xp: number | null;
  hp: number | null;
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
    },
    xp: input.xp === undefined ? null : count(input, 'xp', XP_MAX),
    hp: input.hp === undefined ? null : count(input, 'hp', HP_MAX),
    coins: Object.fromEntries(Object.entries(wholeNumbers(input, 'coins', STANDARD_COINS, 0, COINS_MAX)).map(([coin, amount]) => [`srd:${coin}`, amount])),
    items: itemsOf(input),
    message: text(input, 'message', PROPOSAL_LIMITS.message, false),
  };
}

export interface UpdatePlan {
  sheet: SheetPlan;
  xp: { from: number | null; to: number } | null;
  hp: { from: number; to: number } | null;
  inventory: InventoryPlan | null;
  message: string;
}

export const isEmptyPlan = (plan: UpdatePlan): boolean =>
  plan.sheet.changes.length === 0 && !plan.xp && !plan.hp && !(plan.inventory && (plan.inventory.items.length > 0 || Object.keys(plan.inventory.coins).length > 0));

/** Code of a plan: character, message, new values and the values they replace */
export const planCode = (characterId: string, plan: UpdatePlan): string =>
  createHash('sha256')
    .update(JSON.stringify([characterId, plan.sheet.before, plan.sheet.changes, plan.xp, plan.hp, plan.inventory && [plan.inventory.coins, plan.inventory.coinsBefore, plan.inventory.items, plan.inventory.steps], plan.message]))
    .digest('hex')
    .slice(0, 10);

/** What the request changes on this character; throws a readable error where it can't */
export function planUpdate(character: LoadedCharacter, request: UpdateRequest, labels: readonly RulesLabels[]): UpdatePlan {
  const { content, holdings, rules, section, standing } = character;
  const touchesBuild = Object.keys(request.sheet).some((key) => key !== 'story');
  if (touchesBuild && character.missing.includes('content')) throw new Error('The campaign\'s own content could not be loaded, so the sheet cannot be changed safely. Try again later.');
  const sheet = planSheet(section.build, content, request.sheet, labels, character.story, rules ? wizardRulesOptions(rules) : {});

  let xp: UpdatePlan['xp'] = null;
  if (request.xp !== null) {
    if (!rules) throw new Error('The campaign\'s rules could not be loaded, so Experience Points cannot be set. Try again later.');
    if (rules.advancement === 'free') throw new Error('This campaign counts no Experience Points (characters level freely). A DM can change this in the campaign settings.');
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

  let hp: UpdatePlan['hp'] = null;
  if (request.hp !== null) {
    if (!character.play || !character.playKey) throw new Error('The hit points of this character cannot be set yet: its player must open the finished sheet once in the app.');
    const limits = playLimits(character.sheet, content);
    if (request.hp > limits.maxHp) throw new InputError(`"hp" cannot be above the maximum of ${limits.maxHp} hit points the sheet has now. When the change raises the maximum, set the hit points after the player accepted it.`);
    const from = currentHp(character.play, limits);
    if (from !== request.hp) hp = { from, to: request.hp };
  }
  return { sheet, xp, hp, inventory, message: request.message };
}

interface Words {
  dictionary: TranslationDictionary;
  labels: RulesLabels;
}

/** Proposals of the assistant never name a companion */
const changeTexts = ({ dictionary, labels }: Words) => ({ t: dictionary.proposals, storyFields: dictionary.characterWizard.detailsStep.fields, labels, creatureName: (creature: string) => creature });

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
      if (change.kind === 'choice' && character.play?.restChoices?.[change.slotId]) lines.push('  note: the player replaced this choice after a Long Rest; the new picks show once that ends.');
    }
    const effects = sheetDifferences(deriveCharacterSheet(sheet.before, character.content), deriveCharacterSheet(sheet.after, character.content), labels, words.dictionary.proposals.fields);
    if (effects.length > 0) lines.push('', '## What this does to the sheet (without worn items)', ...effects.map((row) => `- ${row.label}: ${row.before} -> ${row.after}`));
    if (sheet.open.length > 0) {
      const resolved = resolveBuild(sheet.after, character.content);
      lines.push('', '## Choices still open afterwards (name them in "choices" or leave them to the player)', ...sheet.open.map((slot) => `- ${slot.id} (${labels.slotTitle(slot)}), ${slot.count - (sheet.after.choices[slot.id]?.length ?? 0)} of ${slot.count} open: ${optionList(slot, resolved, labels)}`));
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
  if (inventory) {
    for (const [coin, change] of Object.entries(inventory.coins)) direct.push(`- ${coin.replace(/^srd:/, '')}: ${inventory.coinsBefore[coin] ?? 0} -> ${(inventory.coinsBefore[coin] ?? 0) + change}`);
    for (const step of inventory.steps) direct.push(`- ${step.free ? `${step.line} (free text)` : `${labels.entry('item', step.line)} [${step.line}]`}: ${step.before} -> ${step.after}`);
  }
  if (direct.length > 0) lines.push('', '## Counts at once, without a confirmation by the player', ...direct);
  return lines.join('\n');
}

/** True while the character takes part in the fight that runs now */
async function isFighting(open: OpenCampaign, characterId: string): Promise<boolean> {
  if (!open.summary.modules.encounters) return false;
  const loaded = await loadRunningEncounter(open.summary.id, open.identity);
  if (!loaded.encounter) return false;
  return deriveState(loaded.events, loaded.authority).combatants.some((combatant) => combatant.characterId === characterId);
}

/** The stored proposal, unless one is open: that one is never overwritten */
async function freeProposal(open: OpenCampaign, characterId: string) {
  const response = await fetchProposal(open.summary.id, characterId);
  if (response.proposal?.status === 'sent') throw new Error('A proposal for this character still waits for the player. It must be answered first, or a DM takes it back through "View proposal" on the character page.');
  if (response.proposal?.status === 'draft') throw new Error('A DM is drafting a proposal for this character. It must be sent or closed first through the players page.');
  return response;
}

/** Writes the plan in order; a failure says what was written before it */
async function write(plan: UpdatePlan, character: LoadedCharacter, open: OpenCampaign): Promise<string[]> {
  const { id } = character;
  const campaignId = open.summary.id;
  const done: string[] = [];
  const reason = clip(plan.message.split('\n')[0] ?? '', REASON_MAX);
  const steps: { what: string; run: () => Promise<unknown> }[] = [];
  if (plan.sheet.changes.length > 0) {
    steps.push({
      what: `a proposal with ${plan.sheet.changes.length} ${plan.sheet.changes.length === 1 ? 'point' : 'points'}, which the player accepts or declines on the character page`,
      run: async () => {
        const response = await freeProposal(open, id);
        const ctx = { characterId: id, campaignId };
        // An answered proposal is replaced; without its key the new one gets its own
        const former = await openProposalAsDm(response, ctx, open.keys).catch(() => null);
        await saveProposal(response, ctx, open.keys, open.identity, { version: PROPOSAL_VERSION, items: proposalItems(plan.sheet), message: plan.message }, 'sent', former?.key ?? null);
      },
    });
  }
  const { xp, hp, inventory } = plan;
  const { rules, play, playKey } = character;
  if (xp && rules) {
    steps.push({
      what: `Experience Points (${xp.to})`,
      run: () => setXpTotal({ campaignId, characterId: id, ownerId: character.ownerId, level: character.section.build.level, rules, total: xp.to, reason }, open.keys, open.identity),
    });
  }
  if (inventory && (inventory.items.length > 0 || Object.keys(inventory.coins).length > 0)) {
    steps.push({
      what: 'coins and items',
      run: async () => recordInventoryChanges(campaignId, open.keys, open.identity, await fetchInventory(campaignId, [id]), [{ id: uuidV7(), characterId: id, coins: inventory.coins, items: inventory.items, reason }], null),
    });
  }
  if (hp && play && playKey) {
    steps.push({
      what: `hit points (${hp.to}); the player's app takes them over when it is open`,
      run: () => {
        const { patch, merge } = playPatch(play, setHitPointsByDm(play, playLimits(character.sheet, character.content), { hp: hp.to }));
        return sendPlayRequest(playKey.key, id, playKey.keyVersion, { kind: 'change', patch, ...(Object.keys(merge).length > 0 ? { merge } : {}), at: Date.now() });
      },
    });
  }
  for (const step of steps) {
    try {
      await step.run();
      done.push(step.what);
    } catch (err) {
      throw new Error(`Could not write ${step.what}: ${explain(err)} ${done.length > 0 ? `Already written: ${done.join('; ')}.` : 'Nothing was written.'} Read the character again before another try.`, { cause: err });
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
        'DM roles: brings a character of the campaign to given values. Sheet values (final ability scores, species, background, choices such as skills, languages, feats, masteries, lineage, class options, cantrips and spells, story fields) become one proposal that the character\'s player accepts or declines in the app; Experience Points, hit points, coins and items count at once. Read the character first (character_read shows the slot ids of all choices, the coins and items) and find references with character_options. Leave out what stays. The first call writes nothing: it answers with old and new values, problems and a code. Show the user these values; after they agreed, call again with the same arguments and "confirm" set to the code. Class, level and approval stay in the app.',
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
            description: 'Whole choices by slot id (character_read), e.g. {"class.skills": ["stealth", "Arcana"]}. Each list replaces all picks of that choice; an empty list opens it again. Values are stored values, references, slugs or names.',
            additionalProperties: { type: 'array', items: { type: 'string' } },
          },
          story: { type: 'object', description: 'New texts of story fields; each replaces the whole field.', properties: Object.fromEntries(STORY_FIELDS.map((field) => [field, { type: 'string', maxLength: LIMITS.storyField }])), additionalProperties: false },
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
        only(input, KEYS);
        const publicId = campaignArg(input);
        const id = optionalId(input, 'id');
        if (!id) throw new InputError('"id" must be a character id from campaign_roster or character_list.');
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        const confirm = text(input, 'confirm', 20, false);
        const request = updateRequest(input);
        try {
          const open = await session.open(publicId);
          requireDm(open);
          const own = await ownCharacter(id);
          if (own && own.campaignId !== open.summary.id) return fail('This character does not play in this campaign.');
          const character = own ? await loadOwnCharacter(session, own, lang) : await loadSharedCharacter(open, id, lang);
          const other: Locale = lang === 'en' ? 'de' : 'en';
          const [dictionary, otherDictionary] = await Promise.all([loadTranslations(lang), loadTranslations(other)]);
          const words: Words = { dictionary, labels: character.labels };
          const plan = planUpdate(character, request, [character.labels, createRulesLabels(otherDictionary, other, character.content, character.section.references)]);
          if (isEmptyPlan(plan)) return { text: 'Nothing to change: the character already has these values.' };
          if (plan.sheet.problems.length > 0) {
            // The rules allow no manual scores for new characters; a DM who sets them decides that here
            const blocking = plan.sheet.problems.filter((issue) => issue.code !== 'abilities.method-not-allowed');
            if (blocking.length > 0) return fail(`Nothing was written. The change breaks rules of the sheet:\n${blocking.map((issue) => `- ${issue.path}: ${character.labels.issue(issue)}`).join('\n')}`);
          }
          if (plan.sheet.changes.length > PROPOSAL_LIMITS.items) return fail(`One proposal holds at most ${PROPOSAL_LIMITS.items} points. Split the change.`);
          if (plan.sheet.changes.length > 0) await freeProposal(open, id);
          if (plan.hp && (await isFighting(open, id))) return fail('The character is in the running fight, where hit points belong to the fight. Set them there in the app or after the fight.');
          const code = planCode(id, plan);
          const values = framed(planText(plan, character, words));
          if (!confirm) return { text: `${values}\n\nNothing was written yet. Show the user these values. When they agree, call character_update again with the same arguments and "confirm": "${code}".` };
          if (confirm !== code) return fail(`Nothing was written: the code does not fit these arguments, or the character changed since. The values now:\n${values}\n\nShow them to the user again; the new code is "${code}".`);
          const done = await write(plan, character, open);
          return { text: `Written: ${done.join('; ')}.` };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
