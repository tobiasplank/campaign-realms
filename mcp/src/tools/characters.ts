/**
 * Character tools (plan 20261215_plan_claude_mcp_server.md, focus of
 * 2026-12-15: create character sheets quickly). The assistant drafts a
 * character of the member's own from a short description: class, species,
 * background (SRD, or with a campaign what its DM unlocked), level, ability
 * scores, alignment and story. Picks
 * that need the member's decisions (skills, spells, equipment options)
 * stay open; the member finishes them in the character wizard, which shows
 * the open steps. Saving goes through the wizard's own section functions,
 * encrypted with the member's keys; a draft belongs to no campaign until
 * the member brings it into one.
 */
import type { Tool, ToolResult } from '../protocol';
import { campaignArg, choice, count, InputError, objectArg, only, optionalId, text } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import { createCharacter, newSectionHandle, parseSectionValue, saveSection } from '../../../src/lib/characters/client';
import { characterEditPath } from '../../../src/lib/characters/paths';
import type { RulesContent } from '../../../src/lib/rules/srd521/content';
import { resolveBuild } from '../../../src/lib/rules/srd521/choices';
import { validateCharacterBuild } from '../../../src/lib/rules/srd521/validate';
import { abilityMethodFor, SCORE_MAX, SCORE_MIN } from '../../../src/lib/rules/srd521/abilities';
import { createEmptyBuild } from '../../../src/lib/rules/srd521';
import { SECTION_VERSION, STORY_FIELDS, type StoryField } from '../../../src/lib/rules/srd521/parse';
import { ALIGNMENTS, type AbilityScores, type CharacterBuild, type Issue } from '../../../src/lib/rules/srd521/types';
import { ABILITIES, type Ability } from '../../../src/lib/srd/schema';
import { localize, parseContentRef } from '../../../src/lib/srd/content';
import { collectReferences } from '../../../src/lib/rules/srd521/references';
import { fetchCharacterRules } from '../../../src/lib/campaign/advancementStore';
import { wizardRulesOptions } from '../../../src/lib/campaign/rules';
import { CHARACTER_OPTION_KINDS } from '../../../src/lib/campaignContent/characterContent';
import { campaignContent, srdContent } from '../rulesSource';
import { createRulesLabels } from '../../../src/components/character/labels';
import type { PlainObject } from '../../../src/lib/validate';
import { explain, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const NAME_MAX = 120;
const STORY_MAX = 4000;
const NOTES_MAX = 4000;
const OPTION_KINDS = ['class', 'species', 'background'] as const;
/** Most options one answer lists */
const OPTIONS_MAX = 150;

/** The entry of a kind for a slug, a reference or a name, or null */
export function findOption(content: RulesContent, kind: (typeof CHARACTER_OPTION_KINDS)[number], value: string): string | null {
  const wanted = value.trim().toLowerCase();
  const entries = content.list(kind);
  const bySlug = content.get(kind, content.resolve(kind, wanted));
  if (bySlug) return bySlug.ref;
  return entries.find((entry) => Object.values(entry.name).some((name) => typeof name === 'string' && name.toLowerCase() === wanted))?.ref ?? null;
}

/** The options of a kind whose name or reference holds every word, one line each */
export function optionLines(content: RulesContent, kind: (typeof CHARACTER_OPTION_KINDS)[number], query: string, lang: Locale): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return content
    .list(kind)
    .filter((entry) => words.every((word) => [entry.ref, ...Object.values(entry.name)].some((name) => name.toLowerCase().includes(word))))
    .map((entry) => {
      const origin = parseContentRef(entry.ref)?.source === 'campaign' ? 'campaign' : 'SRD';
      return `- ${entry.ref}: ${localize(entry.name, lang, ['en'])} (${[origin, entry.category ?? '', entry.requiresApproval ? 'the DM approves it personally' : ''].filter(Boolean).join(', ')})`;
    });
}

/** Six scores from an object with exactly the six abilities */
export function scoresOf(input: PlainObject): AbilityScores {
  only(input, ABILITIES);
  const scores = {} as AbilityScores;
  for (const ability of ABILITIES) {
    const value = input[ability];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < SCORE_MIN || value > SCORE_MAX) throw new InputError(`"abilities.${ability}" must be a whole number from ${SCORE_MIN} to ${SCORE_MAX}.`);
    scores[ability] = value;
  }
  return scores;
}

/** +2/+1 or +1/+1/+1 on different abilities */
export function bonusOf(input: PlainObject): Partial<Record<Ability, number>> {
  only(input, ABILITIES);
  const bonus: Partial<Record<Ability, number>> = {};
  for (const ability of ABILITIES) {
    const value = input[ability];
    if (value === undefined) continue;
    if (value !== 1 && value !== 2) throw new InputError('"backgroundBonus" gives +2 and +1, or +1 to three abilities.');
    bonus[ability] = value;
  }
  const values = Object.values(bonus).sort();
  const fits = (values.length === 2 && values[0] === 1 && values[1] === 2) || (values.length === 3 && values.every((value) => value === 1));
  if (!fits) throw new InputError('"backgroundBonus" gives +2 and +1, or +1 to three abilities.');
  return bonus;
}

/** What the member still has to do in the wizard: open picks and rule errors (codes) */
export function openSteps(issues: readonly Issue[]): { pending: number; errors: string[] } {
  return {
    pending: new Set(issues.filter((issue) => issue.severity === 'incomplete' || issue.code === 'choice.pending').map((issue) => issue.path)).size,
    errors: [...new Set(issues.filter((issue) => issue.severity === 'error').map((issue) => issue.code))],
  };
}

const describeSteps = ({ pending, errors }: ReturnType<typeof openSteps>): string =>
  [pending ? `${pending} choices (skills, spells, equipment and the like) are still open in the wizard.` : '', errors.length ? `Rule problems to fix in the wizard: ${errors.join(', ')}.` : '']
    .filter(Boolean)
    .join(' ') || 'No open steps.';

export function characterTools({ session, origin }: ToolContext): Tool[] {
  return [
    {
      name: 'character_options',
      title: 'List character options',
      description: 'Lists what a character can take, each with its reference and origin (SRD or campaign): classes, species and backgrounds by default, with "kind" also subclasses, feats, languages, spells and items. With "campaign" the campaign\'s own unlocked content and its changes to the SRD count too, with "character" also what is unlocked for this character only. The references go into character_create and character_update.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...CHARACTER_OPTION_KINDS] },
          campaign: { type: 'string', description: 'Campaign id from list_campaigns; without it only the SRD.' },
          character: { type: 'string', description: 'Character id in this campaign (character_list, campaign_roster).' },
          query: { type: 'string', maxLength: 80, description: 'Words of the name; spells and items are long lists.' },
          language: { type: 'string', enum: ['en', 'de'], description: 'Default en.' },
        },
        additionalProperties: false,
      },
      readOnly: true,
      async call(input) {
        only(input, ['kind', 'campaign', 'character', 'query', 'language']);
        const kinds = input.kind === undefined ? OPTION_KINDS : [choice(input, 'kind', CHARACTER_OPTION_KINDS)];
        const publicId = input.campaign === undefined ? null : campaignArg(input);
        const character = optionalId(input, 'character');
        if (character && !publicId) throw new InputError('"character" needs the "campaign" it plays in.');
        const query = text(input, 'query', 80, false);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          session.own();
          const content = publicId ? await campaignContent(await session.open(publicId), character) : await srdContent();
          const parts = kinds.map((kind) => {
            const lines = optionLines(content, kind, query, lang);
            const more = lines.length > OPTIONS_MAX ? `\n(${lines.length - OPTIONS_MAX} more; narrow it down with "query")` : '';
            return `${kind}:\n${lines.slice(0, OPTIONS_MAX).join('\n') || '- none'}${more}`;
          });
          return { text: parts.join('\n\n') };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'character_create',
      title: 'Create a character draft',
      description:
        'Creates a character of the signed-in member as a draft: class, species, background (references, slugs or names from character_options), level, ability scores before the background bonus, background bonus, alignment, story and notes. Choices such as skills, spells and equipment stay open: the member finishes them in the character wizard (the returned link). Without "campaign" only SRD options count; with it also the content its DM unlocked for all characters. The character belongs to no campaign until the member finishes it in the app; the link already names the campaign. Write the story in the member\'s language.',
      inputSchema: {
        type: 'object',
        properties: {
          campaign: { type: 'string', description: 'Campaign id from list_campaigns the character is meant for.' },
          name: { type: 'string', maxLength: NAME_MAX },
          class: { type: 'string' },
          species: { type: 'string' },
          background: { type: 'string' },
          level: { type: 'integer', minimum: 1, maximum: 20, description: 'Default 1. Higher levels leave more choices open.' },
          abilities: {
            type: 'object',
            description: 'Base scores before the background bonus. The standard array 15, 14, 13, 12, 10, 8 or a 27-point buy keeps the build valid; other values count as entered manually.',
            properties: Object.fromEntries(ABILITIES.map((ability) => [ability, { type: 'integer', minimum: SCORE_MIN, maximum: SCORE_MAX }])),
            required: [...ABILITIES],
            additionalProperties: false,
          },
          backgroundBonus: { type: 'object', description: '+2 and +1, or +1 to three of the abilities the background allows, e.g. {"str":2,"con":1}.', properties: Object.fromEntries(ABILITIES.map((ability) => [ability, { type: 'integer', enum: [1, 2] }])), additionalProperties: false },
          alignment: { type: 'string', enum: [...ALIGNMENTS] },
          story: { type: 'object', properties: Object.fromEntries(STORY_FIELDS.map((field) => [field, { type: 'string', maxLength: STORY_MAX }])), additionalProperties: false },
          notes: { type: 'string', maxLength: NOTES_MAX },
          language: { type: 'string', enum: ['en', 'de'], description: 'Language of the member, for the class and species labels on the card. Default en.' },
        },
        required: ['name', 'class', 'species', 'background'],
        additionalProperties: false,
      },
      async call(input) {
        only(input, ['campaign', 'name', 'class', 'species', 'background', 'level', 'abilities', 'backgroundBonus', 'alignment', 'story', 'notes', 'language']);
        const publicId = input.campaign === undefined ? null : campaignArg(input);
        const name = text(input, 'name', NAME_MAX);
        const wanted = { class: text(input, 'class', 80), species: text(input, 'species', 80), background: text(input, 'background', 80) };
        const level = input.level === undefined ? 1 : count(input, 'level', 20);
        if (level < 1) throw new InputError('"level" must be from 1 to 20.');
        const scores = input.abilities === undefined ? null : scoresOf(objectArg(input, 'abilities'));
        const bonus = input.backgroundBonus === undefined ? {} : bonusOf(objectArg(input, 'backgroundBonus'));
        const alignment = input.alignment === undefined ? null : choice(input, 'alignment', ALIGNMENTS);
        const storyInput = input.story === undefined ? {} : objectArg(input, 'story');
        only(storyInput, STORY_FIELDS);
        const fields = Object.fromEntries(STORY_FIELDS.map((field) => [field, text(storyInput, field, STORY_MAX, false)])) as Record<StoryField, string>;
        const notes = text(input, 'notes', NOTES_MAX, false);
        const lang: Locale = choice(input, 'language', ['en', 'de'] as const, 'en');
        try {
          const identity = session.own();
          const open = publicId ? await session.open(publicId) : null;
          const [content, rules] = await Promise.all([open ? campaignContent(open, null) : srdContent(), open ? fetchCharacterRules(open.summary.id) : null]);
          const refs = { class: findOption(content, 'class', wanted.class), species: findOption(content, 'species', wanted.species), background: findOption(content, 'background', wanted.background) };
          const missing = OPTION_KINDS.filter((kind) => !refs[kind]);
          if (missing.length) return fail(`Not an option ${open ? 'of this campaign for new characters' : 'of the SRD'}: ${missing.map((kind) => `${kind} "${wanted[kind]}"`).join(', ')}. Use character_options${open ? '' : ' (with "campaign" for the content of a campaign)'}.`);
          const build: CharacterBuild = {
            ...createEmptyBuild(level),
            class: refs.class,
            species: refs.species,
            background: refs.background,
            abilities: scores ? { method: abilityMethodFor(scores), base: scores } : null,
            backgroundBonus: bonus,
            alignment,
          };
          const resolved = resolveBuild(build, content);
          const labels = createRulesLabels(await loadTranslations(lang), lang, content);
          const card = parseSectionValue('card', {
            version: SECTION_VERSION,
            name,
            portrait: null,
            classLabel: labels.classes(resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))),
            speciesLabel: resolved.species ? labels.text(resolved.species.name) : '',
            level,
          });
          const references = collectReferences(build, content);
          const sheet = parseSectionValue('sheet', { version: SECTION_VERSION, build, notes, ...(Object.keys(references).length > 0 ? { references } : {}) });
          const hasStory = STORY_FIELDS.some((field) => fields[field] !== '');
          const story = hasStory ? parseSectionValue('story', { version: SECTION_VERSION, fields }) : null;
          if (!card || !sheet || (hasStory && !story)) return fail('The character does not fit the sheet format.');
          const created = await createCharacter();
          await saveSection(created.id, 'sheet', sheet, newSectionHandle(created.keyVersion), identity);
          await saveSection(created.id, 'card', card, newSectionHandle(created.keyVersion), identity);
          if (story) await saveSection(created.id, 'story', story, newSectionHandle(created.keyVersion), identity);
          const steps = openSteps(validateCharacterBuild(build, content, rules ? wizardRulesOptions(rules) : {}));
          const link = `${origin}${characterEditPath(created.publicId)}${open ? `?campaign=${open.summary.publicId}` : ''}`;
          return {
            text: `Created the character draft "${name}". ${describeSteps(steps)} The member finishes and reviews it here: ${link}`,
          };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
