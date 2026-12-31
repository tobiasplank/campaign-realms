/**
 * Wear and repair of a character's items at the table (phase L2, L3):
 * - automatic wear counts attack rolls per weapon line (a natural 1 counts
 *   three times) and hits taken for the worn armor and shield; when a line
 *   reaches its durability one item moves a stage down;
 * - repairs with a fitting tool (ability check against a DC, material cost)
 *   or a repair spell (Mending, campaign spells with a repair power), once
 *   per item and method until the campaign's rest.
 * Counters and attempts live in the play state; stage changes are owner
 * entries of the inventory ledger (requests for DM roles while conditions
 * change only by hand).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/items';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import { durabilityOf, wearPoints } from '../../lib/rules/srd521/durability';
import { activeStages, conditionLevel, repairRules, stageName, stageOf, worseStage, type ConditionStage } from '../../lib/items/conditions';
import { cantripRepairSpells, lineDurability, repairOptions, spellBlocked, stageShift, type LineDurability, type RepairOption, type RepairSpell } from '../../lib/items/care';
import { toolOutcome } from '../../lib/rules/srd521/repair';
import { applyInventoryChanges, copperToCoins, type ItemChange } from '../../lib/campaign/inventory';
import type { HeldMaterial } from '../../lib/items/materials';
import { takeFromPurse } from '../../lib/campaign/currency';
import { defaultConditionOf } from '../../lib/items/carried';
import { addRepair, addWear, clearWear, wearKey, type CharacterPlayState } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { PlayStateStore } from '../play/usePlayState';
import type { Roller } from '../play/useRoller';
import type { InventoryLedgerView } from './useInventoryLedger';
import { useOneWindow } from './useOneWindow';

export interface ItemCare {
  /** Stages in force (empty while conditions are off) */
  stages: readonly ConditionStage[];
  /** An attack roll with a weapon line; `fumble` for a natural 1 */
  weaponUsed: (ref: string, condition: string | undefined, fumble: boolean) => void;
  /** Repairs a carried line offers; with `spell` the spell options of that spell only (a cast from the spellbook or by another character) */
  optionsFor: (ref: string, condition: string, spell?: RepairSpell) => RepairOption[];
  /** Why no repair spell (or `spell`) can repair a line right now; null when one can */
  spellBlocked: (condition: string, spell?: RepairSpell) => ReturnType<typeof spellBlocked>;
  /** Tries a repair; resolves once stored */
  repair: (ref: string, condition: string, option: RepairOption) => Promise<void>;
  /** Repairs wait for a DM role (conditions change only by hand) */
  byRequest: boolean;
  /** Uses left before the line loses its next stage, of how many per stage; null when it doesn't wear or wear is set by hand */
  durability: (ref: string, condition: string | undefined) => LineDurability | null;
  /** Damaged (below the default stage), nicked (uses worn off in its stage) or repairable right now */
  needsRepair: (ref: string, condition: string) => boolean;
  /** Repair cantrips the character knows (offered on item cards) */
  spells: readonly RepairSpell[];
  /** Carried rules item lines with their stage (Mending's item choice) */
  lines: readonly { ref: string; condition: string; quantity: number }[];
  /** Where the entries of the lines stand, for their pictures */
  content: RulesContent;
}

export const ItemCareContext = createContext<ItemCare | null>(null);
export const useItemCareContext = () => useContext(ItemCareContext);

export interface ItemCareInput {
  sheet: CharacterSheet;
  content: RulesContent;
  ledger: InventoryLedgerView | null;
  state: CharacterPlayState;
  update: PlayStateStore['update'];
  /** What came from another device, which counted the wear for it, or took something back */
  taken: PlayStateStore['taken'];
  roller: Roller | null;
  dictionary: TranslationDictionary;
  itemName: (ref: string) => string;
  /** Nothing changed here is stored any more, so nothing counts either */
  stopped: boolean;
  /** False where another browser counts the wear (the DM view of a player's character) */
  countsWear: boolean;
  /** Name the browser's windows share the play state under: a hit reaches all of them, and one counts it; null where they don't */
  channel: string | null;
}

export function useItemCare({ sheet, content, ledger, state, update, taken, roller, dictionary, itemName, stopped, countsWear, channel }: ItemCareInput): ItemCare | null {
  const t = dictionary.itemConditions;
  const settings = ledger?.conditions ?? null;
  const stages = useMemo(() => activeStages(settings), [settings]);
  const automatic = settings?.wear === 'automatic';
  const rules = repairRules(settings);
  const latest = useRef(state);
  latest.current = state;
  const nameOf = useCallback((stage: ConditionStage) => stageName(stage, t.stages), [t.stages]);

  /** Whether this window can count wear: with the inventory open and its changes stored */
  const counts = ledger !== null && automatic && countsWear && stages.length > 0 && !stopped;

  /** Counts wear on one line; moves one item down a stage when it is worn out */
  const wearLine = useCallback(
    (ref: string, condition: string | undefined, points: number) => {
      if (!ledger || !counts) return;
      const item = content.get('item', ref);
      const durability = item ? durabilityOf(ref, item.data) : null;
      const current = stageOf(stages, condition);
      if (!durability || !current) return;
      const key = wearKey(ref, current.id);
      // Armor and shield wear with the same hit, one after the other
      let worn = false;
      update((now) => {
        const counted = addWear(now, key, points, durability);
        worn = counted.worn;
        return worn ? clearWear(counted.state, key) : counted.state;
      });
      const next = worn ? worseStage(stages, current.id) : null;
      if (!next) return;
      void ledger
        .changeCondition(stageShift(ref, current.id, next.id), {}, 'wear', '')
        .then(() => showToast(formatMessage(t.wornDown, { item: itemName(ref), stage: nameOf(next) }), next.unusable ? 'warning' : 'info'))
        .catch((err) => console.warn('[conditions] Recording wear failed:', err));
    },
    [ledger, counts, stages, content, update, itemName, nameOf, t.wornDown],
  );

  const counting = useOneWindow(channel && `realm-wear:${channel}`, counts);
  // Hits taken: lost hit points or temporary hit points wear the armor and shield
  const lastHp = useRef<{ damage: number; tempHp: number } | null>(null);
  const lastTaken = useRef<CharacterPlayState | null>(null);
  useEffect(() => {
    const previous = taken.current.state !== lastTaken.current ? taken.current.state : lastHp.current;
    lastTaken.current = taken.current.state;
    lastHp.current = { damage: state.damage, tempHp: state.tempHp };
    if (!previous || !counting.current) return;
    if (state.damage > previous.damage || state.tempHp < previous.tempHp) {
      const ac = sheet.armorClass;
      if (ac.armor) wearLine(ac.armor, ac.armorCondition, wearPoints(false));
      if (ac.shield) wearLine(ac.shield, ac.shieldCondition, wearPoints(false));
    }
  }, [state.damage, state.tempHp, sheet.armorClass, wearLine, taken, counting]);

  const weaponUsed = useCallback((ref: string, condition: string | undefined, fumble: boolean) => wearLine(ref, condition, wearPoints(fumble)), [wearLine]);

  const tried = useCallback((key: string) => Boolean(latest.current.repairs?.[key]), []);
  // Repair materials in the inventory (material rule)
  const heldMaterials = useMemo((): HeldMaterial[] => {
    if (!ledger || !rules.materials) return [];
    const holdings = applyInventoryChanges(sheet.equipment, ledger.changes, ledger.book, defaultConditionOf(settings));
    return holdings.items.flatMap((line) => {
      if (!('ref' in line)) return [];
      const repairs = content.get('item', line.ref)?.data.repairs;
      return repairs ? [{ ref: line.ref, ...(line.condition ? { condition: line.condition } : {}), held: line.quantity, repairs }] : [];
    });
  }, [ledger, rules.materials, sheet.equipment, settings, content]);
  // Repair cantrips the character knows (Mending, campaign cantrips with a repair power)
  const ownSpells = useMemo(() => cantripRepairSpells(sheet, (ref) => content.get('spell', ref)?.data ?? null), [sheet, content]);
  const optionsFor = useCallback(
    (ref: string, condition: string, spell?: RepairSpell): RepairOption[] => {
      const item = content.get('item', ref);
      if (!item || stages.length === 0) return [];
      if (spell) {
        return repairOptions({
          ref,
          data: item.data,
          condition,
          stages,
          rules: { ...rules, tools: false },
          sheet,
          toolAbility: () => null,
          tried,
          lineKey: wearKey(ref, condition),
          perStage: durabilityOf(ref, item.data) ?? 0,
          ...(automatic ? { wear: latest.current.wear?.[wearKey(ref, stageOf(stages, condition)?.id ?? condition)] ?? 0 } : {}),
          spells: [spell],
        });
      }
      const options = repairOptions({
        ref,
        data: item.data,
        condition,
        stages,
        rules,
        sheet,
        toolAbility: (tool) => content.get('item', tool)?.data.tool?.ability ?? null,
        tried,
        lineKey: wearKey(ref, condition),
        perStage: durabilityOf(ref, item.data) ?? 0,
        // Small nicks count only with automatic wear
        ...(automatic ? { wear: latest.current.wear?.[wearKey(ref, stageOf(stages, condition)?.id ?? condition)] ?? 0 } : {}),
        ...(rules.materials ? { materials: heldMaterials } : {}),
        spells: ownSpells,
      });
      // A check asked of the owner never comes back here: DM roles get the repairs without one
      return roller?.asks ? options.filter((option) => option.dc === undefined) : options;
    },
    [content, stages, rules, sheet, tried, automatic, heldMaterials, roller, ownSpells],
  );

  const repairRest = rules.rest;
  const repair = useCallback(
    async (ref: string, condition: string, option: RepairOption) => {
      if (!ledger || option.tried) return;
      const lineKey = wearKey(ref, condition);
      const name = itemName(ref);
      const mark = () => {
        if (repairRest !== 'free') update((now) => addRepair(now, `${option.method}:${lineKey}`, repairRest));
      };
      // Above the default stage only a Dungeon Master's decision moves an item
      const mode = automatic && !option.aboveDefault ? 'repair' : 'request';
      // Small nicks: the stage stays, the uses worn off in it come back
      const mendNicks = () => {
        update((now) => clearWear(now, wearKey(ref, condition)));
        showToast(formatMessage(t.nicksMended, { item: name }));
      };
      if (option.method === 'spell') {
        mark();
        if (option.touchUp) {
          mendNicks();
          return;
        }
        await ledger.changeCondition(stageShift(ref, condition, option.target.id), {}, mode, '');
        showToast(formatMessage(mode === 'repair' ? t.repaired : t.repairRequested, { item: name, stage: nameOf(option.target) }));
        return;
      }
      if (option.material?.missing) {
        showToast(t.repairNoMaterial, 'warning');
        return;
      }
      // Material is paid with the character's coins, or taken from the inventory under the material rule
      const holdings = applyInventoryChanges(sheet.equipment, ledger.changes, ledger.book, defaultConditionOf(settings));
      const paid = option.cost > 0 ? takeFromPurse(holdings.coins, copperToCoins(option.cost, ledger.book), ledger.book) : {};
      if (!paid) {
        showToast(t.repairNoMoney, 'warning');
        return;
      }
      const pieces: ItemChange[] = option.material ? [{ ref: option.material.ref, quantity: -option.material.count, ...(option.material.condition ? { condition: option.material.condition } : {}) }] : [];
      const label = formatMessage(t.repairCheck, { item: name });
      const entry = roller?.d20('check', label, option.bonus ?? 0, option.ability, undefined, { booked: true });
      if (!entry || option.dc === undefined) return;
      mark();
      const outcome = toolOutcome(entry.total, option.dc);
      const coins = outcome.materialLost ? paid : {};
      const used = outcome.materialLost ? pieces : [];
      const anything = Object.keys(coins).length > 0 || used.length > 0;
      if (outcome.success && option.touchUp) {
        if (anything) await ledger.changeCondition(used, coins, 'wear', '');
        mendNicks();
      } else if (outcome.success) {
        await ledger.changeCondition([...stageShift(ref, condition, option.target.id), ...used], coins, mode, '');
        showToast(formatMessage(automatic ? t.repaired : t.repairRequested, { item: name, stage: nameOf(option.target) }));
      } else if (outcome.materialLost && anything) {
        await ledger.changeCondition(used, coins, 'wear', '');
        showToast(formatMessage(t.repairFailedMaterial, { item: name }), 'warning');
      } else {
        showToast(formatMessage(t.repairFailed, { item: name }), 'warning');
      }
    },
    [ledger, itemName, repairRest, update, automatic, t, nameOf, sheet.equipment, settings, roller],
  );

  const lines = useMemo(() => {
    if (!ledger) return [];
    const holdings = applyInventoryChanges(sheet.equipment, ledger.changes, ledger.book, defaultConditionOf(settings));
    return holdings.items.flatMap((line) => ('ref' in line && line.condition && line.quantity > 0 ? [{ ref: line.ref, condition: line.condition, quantity: line.quantity }] : []));
  }, [ledger, sheet.equipment, settings]);

  // Only automatic wear counts uses; with conditions set by Dungeon Masters there is nothing to count down
  const durability = (ref: string, condition: string | undefined): LineDurability | null => {
    if (!automatic) return null;
    const item = content.get('item', ref);
    const perStage = item ? durabilityOf(ref, item.data) : null;
    const current = stageOf(stages, condition);
    if (!perStage || !current) return null;
    return lineDurability(stages, current.id, perStage, state.wear?.[wearKey(ref, current.id)] ?? 0);
  };

  if (!ledger || stages.length === 0) return null;
  const blocked = (condition: string, spell?: RepairSpell) => spellBlocked({ stages, rules, condition, spells: spell ? [spell] : ownSpells });
  const needsRepair = (ref: string, condition: string) => {
    const uses = durability(ref, condition);
    return ['worn', 'unusable'].includes(conditionLevel(stages, condition)?.kind ?? '') || (uses !== null && uses.stageLeft < uses.stageTotal) || optionsFor(ref, condition).length > 0;
  };
  return { stages, weaponUsed, optionsFor, needsRepair, spellBlocked: blocked, spells: ownSpells, repair, byRequest: !automatic, durability, lines, content };
}
