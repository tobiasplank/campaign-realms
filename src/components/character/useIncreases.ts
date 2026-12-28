/**
 * The increases of a background that don't fit, as questions: which score
 * rises instead, for every increase that has to move (src/lib/rules/srd521/
 * increases.ts). Shared by the player's sheet, the player's answer to the DM
 * and the DM's page for one character.
 */
import { useMemo, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { ABILITIES, type Ability } from '../../lib/srd/vocabulary';
import { issueTarget, type ChecklistStep } from '../../lib/characters/wizardChecklist';
import { resolvedAbilityScores } from '../../lib/rules/srd521/abilities';
import type { ResolvedBuild } from '../../lib/rules/srd521/choices';
import { increaseRepair, increaseRoom, increaseShapes, increasesFrom, NO_PICKS, onlyWay, openIncreases, picksFrom, type IncreasePicks, type IncreaseRepair, type IncreaseRoom, type Increases, type IncreaseShapes } from '../../lib/rules/srd521/increases';
import type { AbilityScores } from '../../lib/rules/srd521/types';
import { formatMessage } from '../../lib/ui/format';
import type { RulesLabels } from './labels';

export interface IncreaseQuestion {
  repair: IncreaseRepair;
  allowed: readonly Ability[];
  room: IncreaseRoom;
  /** Ways to make the whole choice anew */
  shapes: IncreaseShapes;
  /** The abilities that are left when there is nothing to choose */
  way: Ability[] | null;
  /** No score has room: what has to change first, and the wizard step where */
  stuck: { later: boolean; step: ChecklistStep } | null;
  picks: IncreasePicks;
  setPicks: (picks: IncreasePicks) => void;
  /** The complete choice; null while something is missing */
  value: Increases | null;
  /** The choice other picks would make */
  valueOf: (picks: IncreasePicks) => Increases | null;
  /** The scores of the sheet with these increases, feats included; null while no scores are assigned */
  scoresWith: (increases: Increases) => AbilityScores | null;
  /** Scores that fall when the choice counts */
  drops: { ability: Ability; before: number; after: number }[];
  /** Scores the choice changes, as the sheet shows them then */
  changed: { ability: Ability; score: number }[];
}

const NO_ROOM: IncreaseRoom = { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 };

/** The later increase that takes the room of the background's abilities, or the scores themselves */
function stuckAt(resolved: ResolvedBuild, allowed: readonly Ability[]): IncreaseQuestion['stuck'] {
  const slot = resolved.slots.find(({ id, kind }) => kind === 'ability-increase' && allowed.some((ability) => resolved.picks.get(id)?.includes(ability)));
  return slot ? { later: true, step: issueTarget({ severity: 'error', code: 'abilities.above-maximum', path: slot.id }, resolved).step } : { later: false, step: 'abilities' };
}

export function useIncreases(resolved: ResolvedBuild | null, proposed: Increases | null = null): IncreaseQuestion {
  const build = resolved?.build;
  const allowed = useMemo(() => resolved?.background?.data.abilityScores ?? [], [resolved]);
  const base = build?.abilities?.base ?? null;
  const room = useMemo(() => (resolved ? increaseRoom(resolved) : NO_ROOM), [resolved]);
  const repair = useMemo(() => increaseRepair(build?.backgroundBonus ?? {}, allowed, base, room), [build, allowed, base, room]);
  const shapes = useMemo(() => increaseShapes(allowed, room), [allowed, room]);
  const [chosen, setPicks] = useState<IncreasePicks | null>(null);
  const wanted = chosen ?? (proposed ? picksFrom(repair, proposed) : NO_PICKS);
  // One shape alone needs no question
  const picks = shapes.even !== shapes.split && wanted.even !== shapes.even ? { ...NO_PICKS, even: shapes.even } : wanted;
  const valueOf = (next: IncreasePicks) => increasesFrom(repair, next, allowed, base, room);
  const value = valueOf(picks);
  const scoresWith = (increases: Increases) => (resolved && base ? resolvedAbilityScores({ ...resolved, build: { ...resolved.build, backgroundBonus: increases } }) : null);
  const now = build ? scoresWith(build.backgroundBonus) : null;
  const next = value && now ? scoresWith(value) : null;
  const moved = now && next ? ABILITIES.filter((ability) => next[ability] !== now[ability]) : [];
  return {
    repair,
    allowed,
    room,
    shapes,
    way: onlyWay(openIncreases(repair, picks.even), repair.kept, allowed, room),
    stuck: resolved && base && repair.whole && allowed.length > 1 && !shapes.split && !shapes.even ? stuckAt(resolved, allowed) : null,
    picks,
    setPicks,
    value,
    valueOf,
    scoresWith,
    drops: now && next ? moved.filter((ability) => next[ability] < now[ability]).map((ability) => ({ ability, before: now[ability], after: next[ability] })) : [],
    changed: next ? moved.map((ability) => ({ ability, score: next[ability] })) : [],
  };
}

const list = (names: readonly string[], lang: string) => new Intl.ListFormat(lang).format(names);

/** What the button that applies the choice does, in words */
export function increaseAction({ repair, value }: Pick<IncreaseQuestion, 'repair' | 'value'>, labels: RulesLabels, dictionary: TranslationDictionary, lang: string): string {
  const t = dictionary.characters.increases;
  if (!value) return t.pickFirst;
  const raised = ABILITIES.filter((ability) => value[ability] && !repair.kept[ability]).sort((a, b) => (value[b] ?? 0) - (value[a] ?? 0));
  const to = list(raised.map(labels.ability), lang);
  const [misfit] = repair.misfits;
  return !repair.whole && repair.misfits.length === 1 && misfit ? formatMessage(t.replace, { to, from: labels.ability(misfit.ability) }) : formatMessage(t.raise, { to });
}
