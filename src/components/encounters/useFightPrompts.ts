/**
 * What the action panel of a running fight opens with (split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * reaction prompts with their time (G5) and the weapon, spell or feature the
 * character's sheet chose for the fight (S2).
 */
import { useEffect, useRef, useState } from 'react';
import '../../i18n/parts/characters';
import { sheetWeaponName } from '../../lib/encounters/weaponNames';
import { dmReactionTriggers, reactionStart, reactionTriggers } from '../../lib/encounters/reactions';
import { parseSheetAct, SHEET_ACT_MAX, sheetActTarget } from '../../lib/encounters/sheetAct';
import type { Combatant } from '../../lib/encounters/state';
import { takeHandoff } from '../../lib/ui/handoff';
import type { ReactionPreset } from './actionPanel';
import type { Fight } from './fightActions';
import { combatantOf } from './useFight';

export function useFightPrompts({ dictionary, lang, isDm, state, loaded, reactionSeconds, mine, pcSheets, pcSpells, pcFeatures, ownPlay, blockedPlay }: Fight) {
  /** Players: what a reaction prompt chose for the panel (G5); outside their turn the panel shows their Reactions (S2) */
  const [reactionPreset, setReactionPreset] = useState<ReactionPreset | undefined>(undefined);
  /** Only a new choice opens the panel anew; when one ends with its turn, whatever is being prepared in the panel stays */
  const [panelKey, setPanelKey] = useState('panel');
  const openPanel = (preset: ReactionPreset) => {
    setReactionPreset(preset);
    setPanelKey(preset.key);
  };
  /** Players: reaction prompts answered or dismissed, and when each one first showed */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [reactionsSince] = useState(() => reactionStart(state, loaded.events, reactionSeconds, Date.now()));
  const promptSeen = useRef(new Map<string, number>());
  const [now, setNow] = useState(() => Date.now());

  // A reaction ends with the turn it was taken in; the panel leaves its choice of a target by itself (panelTurn.ts)
  useEffect(() => {
    setReactionPreset(undefined);
  }, [state.turn]);

  // The character's sheet chose a weapon or spell for the fight (S2): the panel opens with it
  const sheetReady = state.combatants.filter((item) => item.kind === 'pc' && mine(item) && !!item.characterId && pcSheets.has(item.characterId) && pcSpells.has(item.characterId) && (ownPlay.has(item.characterId) || blockedPlay.has(item.characterId)));
  const sheetReadyKey = sheetReady.map((item) => item.pid).join(' ');
  useEffect(() => {
    for (const item of sheetReady) {
      const characterId = item.characterId!;
      const act = parseSheetAct(takeHandoff(sheetActTarget(characterId), SHEET_ACT_MAX));
      if (!act) continue;
      const key = `sheet:${act.kind}:${act.ref}:${Date.now()}`;
      if (act.kind === 'attack') {
        const derived = pcSheets.get(characterId)!;
        openPanel({ key, actor: item.pid, attack: sheetWeaponName(act.ref, derived.content, lang, dictionary.characters.play.unarmedStrike) });
      } else if (act.kind === 'feature') {
        openPanel({ key, actor: item.pid, feature: act.ref });
      } else {
        const spell = pcSpells.get(characterId)?.find((entry) => entry.entry.ref === act.ref);
        if (spell) openPanel({ key, actor: item.pid, spell: spell.name });
      }
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the handoff is taken once, when the reader's characters and their sheets are there
  }, [sheetReadyKey]);

  // Reaction prompts (G5): attacks and saves against own characters since the reader came; DM roles for creatures with a stat block Reaction
  const triggers = reactionSeconds === 0 ? [] : isDm ? dmReactionTriggers(state, reactionsSince) : reactionTriggers(state, mine, reactionsSince);
  const triggerKeys = triggers.map((item) => item.key).join(' ');
  useEffect(() => {
    const at = Date.now();
    for (const key of triggerKeys.split(' ')) if (key && !promptSeen.current.has(key)) promptSeen.current.set(key, at);
    setNow(at);
  }, [triggerKeys]);
  const prompts = triggers.flatMap((item) => {
    const seen = promptSeen.current.get(item.key);
    const left = seen === undefined ? reactionSeconds : Math.ceil((seen + reactionSeconds * 1000 - now) / 1000);
    return answered.has(item.key) || left <= 0 ? [] : [{ trigger: item, left }];
  });
  const prompting = prompts.length > 0;
  useEffect(() => {
    if (!prompting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [prompting]);
  const answer = (key: string) => setAnswered((before) => new Set([...before, key]));
  /** Reaction spells of a character (casting time "Reaction") */
  const reactionSpells = (item: Combatant | undefined): string[] =>
    item?.characterId ? (pcSpells.get(item.characterId) ?? []).filter((spell) => spell.at(spell.entry.level).cost === 'reaction').map((spell) => spell.name) : [];

  /** Class features a character uses as its Reaction when attacked (Uncanny Dodge, Deflect Attacks) */
  const reactionFeatures = (item: Combatant | undefined): { key: string; name: string }[] =>
    item?.characterId ? (pcFeatures.get(item.characterId) ?? []).filter((feature) => feature.cost === 'reaction').map(({ key, name }) => ({ key, name })) : [];
  /** A DM-run creature's Reactions from its stat block (Parry), keyed by their name */
  const statBlockReactions = (item: Combatant | undefined): { key: string; name: string }[] =>
    item && !item.characterId ? item.attacks.filter((option) => option.cost === 'reaction').map(({ name }) => ({ key: name, name })) : [];

  /** What a prompt offers beside "not now": the target's reaction spells and features */
  const offersOf = ({ trigger }: (typeof prompts)[number]) => {
    const target = combatantOf(state, trigger.target);
    return { spells: reactionSpells(target), features: trigger.kind !== 'attack' ? [] : isDm ? statBlockReactions(target) : reactionFeatures(target) };
  };
  const choose = ({ trigger }: (typeof prompts)[number], chosen?: { spell: string } | { feature: string }) => {
    answer(trigger.key);
    if (chosen && isDm && 'feature' in chosen) {
      // Stat block Reactions: effects like Parry act on the creature itself, attacks aim at the attacker
      const option = combatantOf(state, trigger.target)?.attacks.find((item) => item.name === chosen.feature);
      openPanel({ key: trigger.key, prompted: true, actor: trigger.target, attack: chosen.feature, ...(option?.effect ? {} : { target: trigger.actor }) });
      return;
    }
    openPanel({ key: trigger.key, prompted: true, actor: trigger.target, ...(chosen ? { ...chosen, target: trigger.actor } : {}) });
  };

  return { preset: reactionPreset, panelKey, prompts, offersOf, choose, dismiss: answer };
}
