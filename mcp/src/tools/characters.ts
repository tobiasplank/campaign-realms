/**
 * Character tools (plan 20261215_plan_claude_mcp_server.md, focus of
 * 2026-12-15: create character sheets quickly). The assistant drafts a
 * character of the member's own from a short description: SRD class,
 * species, background, level, ability scores, alignment and story. Picks
 * that need the member's decisions (skills, spells, equipment options)
 * stay open; the member finishes them in the character wizard, which shows
 * the open steps. Saving goes through the wizard's own section functions,
 * encrypted with the member's keys; a draft belongs to no campaign until
 * the member brings it into one.
 */
import type { Tool, ToolResult } from '../protocol';
import { choice, count, InputError, objectArg, only, text } from '../input';
import { loadTranslations, type Locale } from '../../../src/i18n';
import { createCharacter, newSectionHandle, parseSectionValue, saveSection } from '../../../src/lib/characters/client';
import { characterEditPath } from '../../../src/lib/characters/paths';
import { loadWizardSources } from '../../../src/lib/srd/wizardSources';
import { createRulesContent, type RulesContent } from '../../../src/lib/rules/srd521/content';
import { resolveBuild } from '../../../src/lib/rules/srd521/choices';
import { validateCharacterBuild } from '../../../src/lib/rules/srd521/validate';
import { abilityMethodFor, SCORE_MAX, SCORE_MIN } from '../../../src/lib/rules/srd521/abilities';
import { createEmptyBuild } from '../../../src/lib/rules/srd521';
import { SECTION_VERSION, STORY_FIELDS, type StoryField } from '../../../src/lib/rules/srd521/parse';
import { ALIGNMENTS, type AbilityScores, type CharacterBuild, type Issue } from '../../../src/lib/rules/srd521/types';
import { ABILITIES, type Ability } from '../../../src/lib/srd/schema';
import { localize } from '../../../src/lib/srd/content';
import { createRulesLabels } from '../../../src/components/character/labels';
import type { PlainObject } from '../../../src/lib/validate';
import { explain, type ToolContext } from './context';

const fail = (message: string): ToolResult => ({ text: message, isError: true });

const NAME_MAX = 120;
const STORY_MAX = 4000;
const NOTES_MAX = 4000;
const OPTION_KINDS = ['class', 'species', 'background'] as const;

let contentCache: Promise<RulesContent> | null = null;
export function srdContent(): Promise<RulesContent> {
  contentCache ??= loadWizardSources()
    .then((sources) => createRulesContent(sources))
    .catch((err: unknown) => {
      contentCache = null;
      throw err;
    });
  return contentCache;
}

/** The SRD entry of a kind for a slug or a name, or null */
export function findOption(content: RulesContent, kind: (typeof OPTION_KINDS)[number], value: string): string | null {
  const wanted = value.trim().toLowerCase();
  const entries = content.list(kind);
  const bySlug = content.get(kind, content.resolve(kind, wanted));
  if (bySlug) return bySlug.ref;
  return entries.find((entry) => Object.values(entry.name).some((name) => typeof name === 'string' && name.toLowerCase() === wanted))?.ref ?? null;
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
      description: 'Lists the SRD classes, species and backgrounds a new character can take, with the slug to use in character_create.',
      inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: [...OPTION_KINDS] } }, additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['kind']);
        const kinds = input.kind === undefined ? OPTION_KINDS : [choice(input, 'kind', OPTION_KINDS)];
        try {
          session.own();
          const content = await srdContent();
          const lines = kinds.map((kind) => `${kind}: ${content.list(kind).map((entry) => `${entry.ref.split(':').at(-1)} (${localize(entry.name, 'en', ['en'])})`).join(', ')}`);
          return { text: lines.join('\n') };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
    {
      name: 'character_create',
      title: 'Create a character draft',
      description:
        'Creates a character of the signed-in member as a draft from the SRD: class, species, background (slugs or names from character_options), level, ability scores before the background bonus, background bonus, alignment, story and notes. Choices such as skills, spells and equipment stay open: the member finishes them in the character wizard (the returned link). Only SRD options; the character belongs to no campaign until the member brings it into one in the app. Write the story in the member\'s language.',
      inputSchema: {
        type: 'object',
        properties: {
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
        only(input, ['name', 'class', 'species', 'background', 'level', 'abilities', 'backgroundBonus', 'alignment', 'story', 'notes', 'language']);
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
          const content = await srdContent();
          const refs = { class: findOption(content, 'class', wanted.class), species: findOption(content, 'species', wanted.species), background: findOption(content, 'background', wanted.background) };
          const missing = OPTION_KINDS.filter((kind) => !refs[kind]);
          if (missing.length) return fail(`Not an SRD option: ${missing.map((kind) => `${kind} "${wanted[kind]}"`).join(', ')}. Use character_options.`);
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
          const sheet = parseSectionValue('sheet', { version: SECTION_VERSION, build, notes });
          const hasStory = STORY_FIELDS.some((field) => fields[field] !== '');
          const story = hasStory ? parseSectionValue('story', { version: SECTION_VERSION, fields }) : null;
          if (!card || !sheet || (hasStory && !story)) return fail('The character does not fit the sheet format.');
          const created = await createCharacter();
          await saveSection(created.id, 'sheet', sheet, newSectionHandle(created.keyVersion), identity);
          await saveSection(created.id, 'card', card, newSectionHandle(created.keyVersion), identity);
          if (story) await saveSection(created.id, 'story', story, newSectionHandle(created.keyVersion), identity);
          const steps = openSteps(validateCharacterBuild(build, content));
          const link = `${origin}${characterEditPath(created.publicId)}`;
          return {
            text: `Created the character draft "${name}". ${describeSteps(steps)} The member finishes and reviews it here: ${link}`,
            structured: { publicId: created.publicId, link, open: steps },
          };
        } catch (err) {
          return fail(explain(err));
        }
      },
    },
  ];
}
