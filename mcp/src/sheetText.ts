/**
 * A character sheet as text for the model (plan
 * 20261222_plan_assistant_reading_and_book_content.md, step 2): every value
 * the character page shows, with the stable names (references, slot ids,
 * coin keys) the writing tools take. It only arranges what the rules engine,
 * the play state and the inventory derive; nothing is calculated here a
 * second way.
 */
import type { StandingWait } from '../../src/lib/campaign/advancementStore';
import type { SheetGap } from '../../src/lib/encounters/initiative';
import type { Holdings } from '../../src/lib/campaign/inventory';
import type { CharacterStanding } from '../../src/lib/campaign/advancements';
import type { ApprovalState } from '../../src/lib/characters/sharing';
import type { ProposalStatus } from '../../src/lib/characters/proposalWire';
import { spellbookEntries, castingStats, isUnprepared, itemSpellGrants, preparedCounts, type SpellSource } from '../../src/lib/play/spellbook';
import { currentHp, isDead, isDying, isStable, normalizePlayState, playLimits, spentHitDice, spentUses, type CharacterPlayState } from '../../src/lib/play/state';
import { attacksPerAction, weaponAttacks } from '../../src/lib/play/attacks';
import { resolveBuild, type ResolvedBuild } from '../../src/lib/rules/srd521/choices';
import { resolvedAbilityScores, startingIncreases } from '../../src/lib/rules/srd521/abilities';
import { isComplete, validateResolved } from '../../src/lib/rules/srd521/validate';
import { STORY_FIELDS, type CharacterStorySection } from '../../src/lib/rules/srd521/parse';
import type { RulesContent } from '../../src/lib/rules/srd521/content';
import { withRestChoices } from '../../src/lib/rules/srd521/restChoices';
import type { CharacterBuild, CharacterSheet, ChoiceSlot } from '../../src/lib/rules/srd521/types';
import { ABILITIES, SKILLS } from '../../src/lib/srd/schema';
import { featureName, type RulesLabels } from '../../src/components/character/labels';

/** `settled`: never approved in this form, and nothing in it needs an approval */
export type SheetApproval = ApprovalState['kind'] | 'settled';

/** Why Experience Points and levels are not shown as a number */
export const STANDING_WAITS: Record<StandingWait, string> = {
  unconfirmed: "a former member wrote the Experience Points and levels last and no DM has confirmed them. The level stays as it is, nothing is added or changed until a DM confirms them on the campaign's overview",
  unreadable: "the campaign's Experience Points and levels can't be read with the keys at hand",
};

/** What a sheet read shows; `own` parts (notes) only for the member's own characters */
export interface SheetView {
  name: string;
  classLabel: string;
  speciesLabel: string;
  build: CharacterBuild;
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  play: CharacterPlayState | null;
  /** Revision of the stored sheet (`playLimits`) */
  sheetRevision: number;
  own: { status: string; notes: string; campaign: string | null } | null;
  /** Own characters, or shared with the reader */
  story?: CharacterStorySection | null;
  /** Another member's story that is not shared with the reader (or was never written) */
  storyHidden?: boolean;
  /** Coins and items now; absent: the starting equipment */
  holdings?: Holdings | null;
  /** XP and granted level from the campaign's ledger, or the player's own XP */
  standing?: CharacterStanding | null;
  standingWaits?: StandingWait | null;
  approval?: SheetApproval | null;
  /** A proposal of the DM roles for this character */
  proposal?: ProposalStatus | null;
  /** What could not be loaded, so values may differ from the character page */
  missing?: readonly SheetGap[];
}

const GAPS: Record<SheetGap, string> = {
  content: 'The campaign\'s own content could not be loaded: values from homebrew are missing or wrong.',
  inventory: 'The inventory could not be loaded: Armor Class, attacks, items and coins count the starting equipment only.',
};

const APPROVALS: Record<SheetApproval, string> = {
  settled: 'none needed, nothing new on the sheet breaks the campaign rules',
  unread: 'could not be loaded: not known whether it is approved',
  pending: 'waits for the first approval by a DM',
  approved: 'approved by a DM',
  changed: 'changed since the last approval, waits for a DM',
};

const PROPOSALS: Record<ProposalStatus, string> = {
  draft: 'a DM is drafting a change proposal',
  sent: 'a change proposal waits for the player',
  answered: 'the player answered the last change proposal',
};

const list = (values: readonly string[]) => values.filter(Boolean).join(', ');
const named = (name: string, ref: string | null | undefined) => (ref && ref !== name ? `${name} [${ref}]` : name);

const ORIGINS: Record<SpellSource['origin'], string> = {
  cantrip: 'cantrip',
  prepared: 'prepared',
  always: 'always prepared',
  feature: 'cast through a feature',
  book: 'in the spellbook',
  item: 'from an item',
};

/** A pick with its stored value */
function pickText(slot: ChoiceSlot, value: string, resolved: ResolvedBuild, labels: RulesLabels): string {
  return named(labels.pick(slot, value, resolved), value);
}

/** Every choice of the build by slot id, open ones included */
function choiceLines(resolved: ResolvedBuild, labels: RulesLabels): string[] {
  return resolved.slots.map((slot) => {
    const stored = resolved.build.choices[slot.id] ?? [];
    const picks = stored.map((value) => pickText(slot, value, resolved, labels));
    const open = slot.count - stored.length;
    return `- ${slot.id} (${labels.slotTitle(slot)}): ${list(picks) || 'nothing chosen'}${open > 0 ? `; ${open} of ${slot.count} still open` : ''}`;
  });
}

function abilityLines(view: SheetView, resolved: ResolvedBuild): string[] {
  const { sheet, labels, build } = view;
  const total = resolvedAbilityScores(resolved);
  const increases = startingIncreases(resolved);
  const lines = ABILITIES.map((ability) => {
    const value = sheet.abilities[ability];
    const base = build.abilities?.base[ability];
    const background = increases === 'background' ? (build.backgroundBonus[ability] ?? 0) : 0;
    const others = base === undefined ? 0 : total[ability] - base - background;
    const parts = base === undefined ? '' : ` = ${list([`base ${base}`, background ? `background +${background}` : '', others ? `other increases ${labels.modifier(others)}` : ''])}`;
    return `- ${labels.ability(ability)} (${ability}) ${value.score}${parts}; modifier ${labels.modifier(value.modifier)}, save ${labels.modifier(value.save)}${value.saveProficient ? ' (proficient)' : ''}`;
  });
  return [`Entered as: ${build.abilities ? build.abilities.method : 'not entered yet'}${increases === 'final' ? ', final scores: the increases of background and species are included' : increases === 'species' ? '; the species brings its own increases, the background adds none' : ''}`, ...lines];
}

function spellLines(view: SheetView, play: CharacterPlayState | null): string[] {
  const { sheet, labels, content } = view;
  const carried = sheet.carried ?? sheet.equipment.items;
  const grants = itemSpellGrants(carried, play?.equipped, content, play ? (play.attuned ?? []) : undefined);
  const entries = spellbookEntries(sheet, content, grants);
  if (sheet.spellcastingClasses.length === 0 && entries.length === 0) return [];
  const sourceName = (source: SpellSource) => labels.entry(source.kind, source.ref);
  const lines = ['', '## Spells'];
  for (const stats of castingStats(sheet, content, grants)) lines.push(`- ${named(labels.entry(stats.kind, stats.ref), stats.ref)}: save DC ${stats.saveDc}, spell attack ${labels.modifier(stats.attackBonus)}`);
  for (const casting of sheet.spellcastingClasses) if (casting.cantrips > 0) lines.push(`- Cantrips of ${labels.entry('class', casting.class)}: ${casting.knownCantrips.length} of ${casting.cantrips} known`);
  for (const count of preparedCounts(sheet)) lines.push(`- Prepared spells of ${labels.entry('class', count.ref)}: ${count.count} of ${count.max}`);
  for (const entry of [...entries].sort((a, b) => a.level - b.level)) {
    const sources = entry.sources.map((source) => `${sourceName(source)}, ${ORIGINS[source.origin]}`).join('; ');
    lines.push(`- Level ${entry.level}: ${named(labels.entry('spell', entry.ref), entry.ref)} (${sources}${isUnprepared(entry) ? '; not prepared' : ''})`);
  }
  return lines;
}

function inventoryLines(view: SheetView): string[] {
  const { labels, sheet, play, content } = view;
  // Lines keep the version from when they were written; the values shown are those of the current one
  const item = (ref: string) => named(labels.entry('item', ref), content.current(ref));
  const holdings = view.holdings ?? null;
  const worn = Object.entries(play?.equipped ?? {}).flatMap(([slot, held]) => (held ? [`${slot}: ${item(held.ref)}`] : []));
  const items = holdings
    ? holdings.items.map((line) => ('ref' in line ? `- ${line.quantity}x ${item(line.ref)}` : `- ${line.quantity}x ${line.name} (free text)`) + (line.condition ? `, condition ${line.condition}` : ''))
    : sheet.equipment.items.map((line) => `- ${line.quantity}x ${item(line.item)}`);
  const coins = holdings
    ? list(Object.entries(holdings.coins).map(([key, count]) => `${count} ${key.startsWith('srd:') ? key.slice(4) : key}`)) || 'none'
    : `${labels.gp(sheet.equipment.coins)} from the starting equipment`;
  return ['', '## Equipment', ...(items.length ? items : ['- none']), `Coins: ${coins}`, ...(worn.length ? [`Worn or held: ${list(worn)}`] : []), ...(play?.attuned?.length ? [`Attuned: ${list(play.attuned.map(item))}`] : [])];
}

/** Weapons beyond the named categories; magic weapons count through their base */
const singleWeapons = (sheet: CharacterSheet, content: RulesContent): string[] =>
  sheet.proficiencies.weapons.filter((ref) => {
    const data = content.get('item', ref)?.data;
    return data?.weapon && !data.base && !data.magic && !sheet.proficiencies.weaponCategories.includes(data.weapon.category);
  });

/** The sheet as Markdown for the model (pure, tested) */
export function sheetText(view: SheetView): string {
  const { sheet, labels, content } = view;
  const mod = labels.modifier;
  const limits = playLimits(sheet, content, view.sheetRevision);
  const play = view.play ? normalizePlayState(view.play, limits) : null;
  const resolved = resolveBuild(view.build, content);
  // The build may name an older version of campaign content than the one whose values count (FB-17)
  const { build } = resolved;
  const lines: string[] = [`# ${view.name}`];
  if (view.missing?.length) lines.push(...view.missing.map((gap) => `Warning: ${GAPS[gap]}`));
  lines.push(list([`Level ${sheet.level}`, view.classLabel, view.speciesLabel, build.background ? labels.entry('background', build.background) : 'no background', build.alignment ?? '']));
  for (const cls of sheet.classes) lines.push(`- Class: ${named(labels.entry('class', cls.ref), cls.ref)} ${cls.level}${cls.subclass ? `, subclass ${named(labels.entry('subclass', cls.subclass), cls.subclass)}` : ''}`);
  if (build.species) lines.push(`- Species: ${named(labels.entry('species', build.species), build.species)}`);
  if (build.background) lines.push(`- Background: ${named(labels.entry('background', build.background), build.background)}`);
  if (view.own) lines.push(`- ${list([`Status: ${view.own.status}`, view.own.campaign ? `campaign: ${view.own.campaign}` : 'in no campaign'])}`);
  if (view.standing) lines.push(`- Experience Points: ${view.standing.xp}${view.standing.level ? `; level granted by the DM: ${view.standing.level}` : ''}`);
  if (view.standingWaits) lines.push(`- Experience Points: ${STANDING_WAITS[view.standingWaits]}`);
  if (view.approval) lines.push(`- Approval: ${APPROVALS[view.approval]}`);
  if (view.proposal) lines.push(`- Proposal: ${PROPOSALS[view.proposal]}`);

  lines.push('', '## Abilities', ...abilityLines(view, resolved));

  const armor = list([
    sheet.armorClass.armor ? named(labels.entry('item', sheet.armorClass.armor), sheet.armorClass.armor) : sheet.armorClass.unarmoredDefense ? 'Unarmored Defense' : 'no armor',
    sheet.armorClass.shield ? named(labels.entry('item', sheet.armorClass.shield), sheet.armorClass.shield) : '',
  ]);
  const hp = play ? currentHp(play, limits) : sheet.hitPoints.max;
  const speeds = list(Object.entries(sheet.speeds).map(([mode, feet]) => `${mode} ${feet} ft`));
  const senses = list([sheet.darkvision ? `darkvision ${sheet.darkvision} ft` : '', ...Object.entries(sheet.traits?.senses ?? {}).map(([sense, feet]) => `${sense} ${feet} ft`)]);
  lines.push(
    '',
    '## Combat',
    `- Armor Class ${sheet.armorClass.value} (${armor})`,
    `- Hit points ${hp} of ${sheet.hitPoints.max}${play?.tempHp ? ` (+${play.tempHp} temporary)` : ''}`,
    `- Hit dice left: ${sheet.hitPoints.dice.map((die) => `${die.count - (play ? spentHitDice(play, die.die) : 0)} of ${die.count}d${die.die}`).join(', ') || 'none'}`,
    `- Proficiency bonus ${mod(sheet.proficiencyBonus)}; initiative ${mod(sheet.initiative)}; speed ${speeds}${sheet.size ? `; size ${sheet.size}` : ''}`,
    `- Passive Perception ${sheet.passivePerception}, Insight ${sheet.passiveInsight}, Investigation ${sheet.passiveInvestigation}${senses ? `; senses: ${senses}` : ''}`,
  );
  if (sheet.resistances.length) lines.push(`- Resistances: ${list(sheet.resistances)}`);
  const slots = limits.slots.flatMap((count, index) => (count ? [`level ${index + 1}: ${count - (play?.spentSlots[index] ?? 0)} of ${count}`] : []));
  if (slots.length) lines.push(`- Spell slots left: ${list(slots)}`);
  if (limits.pact) lines.push(`- Pact Magic slots left: ${limits.pact.count - (play?.spentPact ?? 0)} of ${limits.pact.count} (level ${limits.pact.level})`);
  for (const use of limits.uses) lines.push(`- ${labels.text(use.name) || use.key} [${use.key}]: ${use.max - (play ? spentUses(play, use.key) : 0)} of ${use.max} left (${use.recharge} rest)`);
  if (play) {
    const dying = isDead(play) ? 'dead' : isDying(play, limits) ? (isStable(play) ? 'stable at 0 hit points' : `dying (death saves: ${play.deathSaves.successes} successes, ${play.deathSaves.failures} failures)`) : '';
    const now = list([dying, ...(play.conditions ?? []), play.exhaustion ? `Exhaustion ${play.exhaustion}` : '', play.inspiration ? 'Heroic Inspiration' : '']);
    if (now) lines.push(`- Now: ${now}`);
  }
  const perAction = attacksPerAction(sheet);
  lines.push('', '## Attacks', ...(perAction > 1 ? [`${perAction} attacks per Attack action`] : []));
  for (const attack of weaponAttacks(sheet, content)) {
    const name = attack.ref === 'unarmed' ? 'Unarmed Strike' : named(labels.entry('item', attack.ref), attack.ref);
    lines.push(`- ${name}: ${mod(attack.attackBonus)}, ${attack.damage}${attack.versatile ? ` (two-handed ${attack.versatile})` : ''} ${attack.damageType}${attack.proficient ? '' : ', not proficient'}${attack.mastery ? `, mastery ${attack.mastery}` : ''}`);
  }

  const own = sheet.traits?.actions ?? [];
  if (own.length) {
    lines.push('', '## Actions of features (on the sheet and in the fight)');
    for (const action of own) {
      const parts = [action.cost, action.does, action.attack ? `attack ${mod(action.attack.bonus)}` : '', action.save ? `${action.save.ability} save DC ${action.save.dc}${action.save.half ? ', half on a success' : ''}` : '', action.formula ? `${action.formula}${action.damageType ? ` ${action.damageType}` : ''}` : '', action.condition ?? '', ...(action.acts ?? []), action.use ?? action.counter ? `spends ${action.spend > 1 ? `${action.spend} of ` : ''}${action.use ?? action.counter}` : ''];
      lines.push(`- ${labels.text(action.name)}: ${list(parts)}`);
    }
  }

  const skill = (key: (typeof SKILLS)[number]) => `${labels.skill(key)} (${key}) ${mod(sheet.skills[key].bonus)}${sheet.skills[key].expertise ? ' expertise' : sheet.skills[key].proficient ? ' proficient' : ''}`;
  const refs = (kind: 'item' | 'language', values: readonly string[], added: readonly string[] = []) => list(values.map((ref) => `${named(labels.entry(kind, ref), ref)}${added.includes(ref) ? ' (added by the DM)' : ''}`)) || 'none';
  const extra = sheet.extraTraining;
  const byDm = (value: string, added: readonly string[] = []) => `${value}${added.includes(value) ? ' (added by the DM)' : ''}`;
  const others = (['skills', 'expertise', 'saves'] as const).flatMap((kind) => (extra?.[kind].length ? [`${kind} ${extra[kind].join(', ')}`] : []));
  lines.push(
    '',
    '## Proficiencies',
    `- Skills: ${list(SKILLS.map(skill))}`,
    `- Armor: ${list(sheet.proficiencies.armor.map((value) => byDm(value, extra?.armor))) || 'none'}`,
    `- Weapons: ${list([...sheet.proficiencies.weaponCategories.map((value) => byDm(value, extra?.weaponCategories)), ...singleWeapons(sheet, content).filter((ref) => !extra?.weapons.includes(ref)).map((ref) => labels.entry('item', ref)), ...(extra?.weapons ?? []).map((ref) => `${named(labels.entry('item', ref), ref)} (added by the DM)`)]) || 'none'}`,
    `- Weapon masteries: ${refs('item', sheet.weaponMasteries)}`,
    `- Tools: ${refs('item', sheet.proficiencies.tools, extra?.tools)}`,
    `- Languages: ${refs('language', sheet.proficiencies.languages, extra?.languages)}`,
    ...(others.length ? [`- Added by the DM as well: ${others.join('; ')}`] : []),
  );

  if (resolved.slots.length) lines.push('', '## Choices (slot id, title, picks)', ...choiceLines(resolved, labels));
  const swapped = Object.entries(play?.restChoices ?? {});
  if (swapped.length) {
    lines.push('Changed after a rest, in force instead of the picks above:');
    // Edits of the sheet since then count as well
    const effective = withRestChoices(build, play?.restChoices, content, play?.restBase, view.sheetRevision);
    for (const [slotId, chosen] of swapped) {
      const picks = effective.choices[slotId] ?? chosen;
      const slot = resolved.slots.find((entry) => entry.id === slotId);
      lines.push(`- ${slotId}: ${list(picks.map((pick) => (slot ? pickText(slot, pick, resolved, labels) : pick)))}`);
    }
  }

  const features = [...new Set(sheet.features.map((feature) => `${featureName(feature, content, labels)} (${feature.source})`))];
  if (features.length) lines.push('', '## Features', list(features));
  if (sheet.feats.length) lines.push(`Feats: ${list(sheet.feats.map((ref) => named(labels.entry('feat', ref), ref)))}`);

  lines.push(...spellLines(view, play), ...inventoryLines({ ...view, play }));

  const issues = validateResolved(resolved, content);
  const problems = issues.filter((issue) => issue.severity !== 'warning');
  if (!isComplete(issues)) lines.push('', '## Open or against the rules', ...problems.map((issue) => `- ${issue.path}: ${labels.issue(issue)}`));

  if (view.own) {
    if (view.own.notes.trim()) lines.push('', '## Sheet notes', view.own.notes.trim());
    if (play?.notes?.trim()) lines.push('', '## Play notes', play.notes.trim());
  }
  const story = view.story;
  if (story) for (const field of STORY_FIELDS) if (story.fields[field].trim()) lines.push('', `## Story: ${field}`, story.fields[field].trim());
  if (view.storyHidden) lines.push('', '## Story', 'Not readable for you: the player has written none or has not shared it. The player shares it on the character page under "Sharing" with "Story visible to the DM" (German: "Hintergrund für den DM sichtbar"). Details such as age, height or faith belong to it. New texts and details can still be proposed with character_update.');
  const profile = Object.entries(story?.profile ?? {}).map(([key, value]) => `${key}: ${value}`);
  if (profile.length) lines.push('', '## Profile', list(profile));
  return lines.join('\n');
}
