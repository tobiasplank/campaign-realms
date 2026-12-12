/**
 * Wear and repair of a character's items at the table (phase L2, L3):
 * - automatic wear counts attack rolls per weapon line (a natural 1 counts
 *   three times) and hits taken for the worn armor and shield; when a line
 *   reaches its durability one item moves a stage down;
 * - repairs with a fitting tool (ability check against a DC, material cost)
 *   or Mending, once per item and method until the campaign's rest.
 * Counters and attempts live in the play state; stage changes are owner
 * entries of the inventory ledger (requests for DM roles while conditions
 * change only by hand).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import { durabilityOf, wearPoints } from '../../lib/rules/srd521/durability';
import { activeStages, repairRules, stageName, stageOf, worseStage, type ConditionStage } from '../../lib/items/conditions';
import { repairOptions, stageShift, toolOutcome, type RepairOption } from '../../lib/items/care';
import { applyInventoryChanges, copperToCoins } from '../../lib/campaign/inventory';
import { takeFromPurse } from '../../lib/campaign/currency';
import { defaultConditionOf } from '../../lib/items/carried';
import { addRepair, addWear, clearWear, wearKey, type CharacterPlayState } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { Roller } from '../play/useRoller';
import type { InventoryLedgerView } from './useInventoryLedger';

export interface ItemCare {
  /** Stages in force (empty while conditions are off) */
  stages: readonly ConditionStage[];
  /** An attack roll with a weapon line; `fumble` for a natural 1 */
  weaponUsed: (ref: string, condition: string | undefined, fumble: boolean) => void;
  /** Repairs a carried line offers */
  optionsFor: (ref: string, condition: string) => RepairOption[];
  /** Tries a repair; resolves once stored */
  repair: (ref: string, condition: string, option: RepairOption) => Promise<void>;
  /** Repairs wait for a DM role (conditions change only by hand) */
  byRequest: boolean;
}

export const ItemCareContext = createContext<ItemCare | null>(null);
export const useItemCareContext = () => useContext(ItemCareContext);

interface ItemCareInput {
  sheet: CharacterSheet;
  content: RulesContent;
  ledger: InventoryLedgerView | null;
  state: CharacterPlayState;
  update: (next: CharacterPlayState) => void;
  roller: Roller | null;
  dictionary: TranslationDictionary;
  itemName: (ref: string) => string;
}

export function useItemCare({ sheet, content, ledger, state, update, roller, dictionary, itemName }: ItemCareInput): ItemCare | null {
  const t = dictionary.itemConditions;
  const settings = ledger?.conditions ?? null;
  const stages = useMemo(() => activeStages(settings), [settings]);
  const automatic = settings?.wear === 'automatic';
  const rules = repairRules(settings);
  const latest = useRef(state);
  latest.current = state;
  const nameOf = useCallback((stage: ConditionStage) => stageName(stage, t.stages), [t.stages]);

  /** Counts wear on one line; moves one item down a stage when it is worn out */
  const wearLine = useCallback(
    (ref: string, condition: string | undefined, points: number) => {
      if (!ledger || !automatic || stages.length === 0) return;
      const item = content.get('item', ref);
      const durability = item ? durabilityOf(ref, item.data) : null;
      const current = stageOf(stages, condition);
      if (!durability || !current) return;
      const key = wearKey(ref, current.id);
      const counted = addWear(latest.current, key, points, durability);
      if (!counted.worn) {
        update(counted.state);
        return;
      }
      const next = worseStage(stages, current.id);
      update(clearWear(counted.state, key));
      if (!next) return;
      void ledger
        .changeCondition(stageShift(ref, current.id, next.id), {}, 'wear', '')
        .then(() => showToast(formatMessage(t.wornDown, { item: itemName(ref), stage: nameOf(next) }), next.unusable ? 'warning' : 'info'))
        .catch((err) => console.warn('[conditions] Recording wear failed:', err));
    },
    [ledger, automatic, stages, content, update, itemName, nameOf, t.wornDown],
  );

  // Hits taken: lost hit points or temporary hit points wear the armor and shield
  const lastHp = useRef<{ damage: number; tempHp: number } | null>(null);
  useEffect(() => {
    const previous = lastHp.current;
    lastHp.current = { damage: state.damage, tempHp: state.tempHp };
    if (!previous || !automatic) return;
    if (state.damage > previous.damage || state.tempHp < previous.tempHp) {
      const ac = sheet.armorClass;
      if (ac.armor) wearLine(ac.armor, ac.armorCondition, wearPoints(false));
      if (ac.shield) wearLine(ac.shield, ac.shieldCondition, wearPoints(false));
    }
  }, [state.damage, state.tempHp, automatic, sheet.armorClass, wearLine]);

  const weaponUsed = useCallback((ref: string, condition: string | undefined, fumble: boolean) => wearLine(ref, condition, wearPoints(fumble)), [wearLine]);

  const tried = useCallback((key: string) => Boolean(latest.current.repairs?.[key]), []);
  const optionsFor = useCallback(
    (ref: string, condition: string): RepairOption[] => {
      const item = content.get('item', ref);
      if (!item || stages.length === 0) return [];
      return repairOptions({
        ref,
        data: item.data,
        condition,
        stages,
        rules,
        sheet,
        toolAbility: (tool) => content.get('item', tool)?.data.tool?.ability ?? null,
        tried,
        lineKey: wearKey(ref, condition),
      });
    },
    [content, stages, rules, sheet, tried],
  );

  const repair = useCallback(
    async (ref: string, condition: string, option: RepairOption) => {
      if (!ledger || option.tried) return;
      const lineKey = wearKey(ref, condition);
      const name = itemName(ref);
      const mark = () => {
        if (rules.rest !== 'free') update(addRepair(latest.current, `${option.method}:${lineKey}`, rules.rest));
      };
      const mode = automatic ? 'repair' : 'request';
      if (option.method === 'spell') {
        mark();
        await ledger.changeCondition(stageShift(ref, condition, option.target.id), {}, mode, '');
        showToast(formatMessage(automatic ? t.repaired : t.repairRequested, { item: name, stage: nameOf(option.target) }));
        return;
      }
      // Material is paid with the character's coins
      const holdings = applyInventoryChanges(sheet.equipment, ledger.changes, ledger.book, defaultConditionOf(settings));
      const paid = option.cost > 0 ? takeFromPurse(holdings.coins, copperToCoins(option.cost, ledger.book), ledger.book) : {};
      if (!paid) {
        showToast(t.repairNoMoney, 'warning');
        return;
      }
      const label = formatMessage(t.repairCheck, { item: name });
      const entry = roller?.d20('check', label, option.bonus ?? 0, option.ability);
      if (!entry || option.dc === undefined) return;
      mark();
      const outcome = toolOutcome(entry.total, option.dc);
      const coins = outcome.materialLost ? paid : {};
      if (outcome.success) {
        await ledger.changeCondition(stageShift(ref, condition, option.target.id), coins, mode, '');
        showToast(formatMessage(automatic ? t.repaired : t.repairRequested, { item: name, stage: nameOf(option.target) }));
      } else if (outcome.materialLost && Object.keys(coins).length > 0) {
        await ledger.changeCondition([], coins, 'wear', '');
        showToast(formatMessage(t.repairFailedMaterial, { item: name }), 'warning');
      } else {
        showToast(formatMessage(t.repairFailed, { item: name }), 'warning');
      }
    },
    [ledger, itemName, rules.rest, update, automatic, t, nameOf, sheet.equipment, settings, roller],
  );

  if (!ledger || stages.length === 0) return null;
  return { stages, weaponUsed, optionsFor, repair, byRequest: !automatic };
}
