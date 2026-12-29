/**
 * What DM roles do with a past fight (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the entries of
 * its three-dot menu and the dialogs behind them, shared by the cards and
 * the history.
 */
import { useState, type ReactNode } from 'react';
import { later } from '../base/Later';
import type { ActionMenuItem } from '../base/ActionMenu';
import type { Locale } from '../../i18n';
import '../../i18n/parts/encounters';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { PastFight, PastLoot } from '../../lib/encounters/pastFights';
import { pastReward, type PastReward } from '../../lib/encounters/pastReward';
import { saveReportEdit, type OpenReport } from '../../lib/encounters/reports';
import type { ContentSource } from '../../lib/rules/srd521/content';
import type { CharacterPicture } from './useCharacterPortraits';
import { usePastLoot } from './usePastLoot';

// Loaded when they are shown (fix plan S8)
const DeleteFightDialog = later(() => import('./DeleteFightDialog'));
const EditFightDialog = later(() => import('./EditFightDialog'));

export interface FightManagerInput {
  dictionary: TranslationDictionary;
  lang: Locale;
  campaignId: string;
  /** Address of the campaign, for the way to the distribution */
  campaignBase: string;
  keys: CampaignKeys | null;
  identity: Identity;
  /** SRD rules content for the values after a fight */
  sources: readonly ContentSource[];
  portraits: ReadonlyMap<string, CharacterPicture>;
  isDm: boolean;
  onChanged: () => void;
}

/** Title of a past fight; one without a report has none */
export const pastTitle = (dictionary: TranslationDictionary, report: OpenReport | undefined): string => (report ? report.report.title || dictionary.encounters.run.untitled : dictionary.encounters.history.unknownTitle);

export interface FightManager {
  /** `reward`: only where the row has no buttons for it */
  items: (fight: PastFight, report: OpenReport | undefined, unconfirmed: boolean, reward?: PastReward | null) => ActionMenuItem[];
  dialogs: ReactNode;
  handOverFirst: (fight: PastFight, title: string) => Promise<boolean>;
  /** What became of a fight's reward; null for players and for fights that gave nothing */
  rewardOf: (fight: PastFight, report: OpenReport | undefined, loot: PastLoot | undefined) => PastReward | null;
  distribute: (fight: PastFight, report: OpenReport | undefined) => void;
  skip: (fight: PastFight) => void;
  /** The fight whose reward is being prepared or skipped */
  working: string | null;
}

export function useFightManager(input: FightManagerInput): FightManager {
  const { dictionary, keys } = input;
  const t = dictionary.encounters.manage;
  const r = dictionary.encounters.reward;
  const loot = usePastLoot(input);
  const rewardOf: FightManager['rewardOf'] = (fight, report, handled) => (input.isDm && keys ? pastReward(fight, report?.report, handled) : null);
  const distribute: FightManager['distribute'] = (fight, report) => void loot.distribute(fight.id, report?.report);
  const skip: FightManager['skip'] = (fight) => void loot.skip(fight.id);
  const [editing, setEditing] = useState<OpenReport | null>(null);
  const [deleting, setDeleting] = useState<{ fight: PastFight; title: string; handover?: true; decide?: (start: boolean) => void } | null>(null);
  const items: FightManager['items'] = (fight, report, unconfirmed, reward = null) =>
    input.isDm && keys
      ? [
          // Handing out a second time asks first: the end screen of the fight does
          ...(reward && reward.state !== 'given' ? [{ id: 'reward', label: reward.state === 'skipped' ? r.distributeAfterAll : r.distribute, icon: 'gift' as const, disabled: loot.working !== null, onSelect: () => distribute(fight, report) }] : []),
          ...(reward?.state === 'open' ? [{ id: 'skip-reward', label: r.skip, icon: 'check' as const, hint: r.skipHint, disabled: loot.working !== null, onSelect: () => skip(fight) }] : []),
          ...(unconfirmed ? [{ id: 'handover', label: t.handover.open, icon: 'heart' as const, onSelect: () => setDeleting({ fight, title: pastTitle(dictionary, report), handover: true }) }] : []),
          ...(report ? [{ id: 'edit', label: t.edit, icon: 'pencil' as const, onSelect: () => setEditing(report) }] : []),
          { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => setDeleting({ fight, title: pastTitle(dictionary, report) }) },
        ]
      : [];
  const close = (start: boolean) => {
    deleting?.decide?.(start);
    setDeleting(null);
  };
  const dialogs = keys && (
    <>
      {editing && (
        <EditFightDialog
          dictionary={dictionary}
          fight={{ title: editing.report.title, note: editing.report.note ?? '', result: editing.report.result }}
          first={{ title: editing.report.edited?.title ?? editing.report.title, result: editing.report.edited?.result !== undefined ? editing.report.edited.result : editing.report.result }}
          save={(edit) => saveReportEdit(input.campaignId, editing, edit, keys, input.identity)}
          onClose={() => setEditing(null)}
          onSaved={input.onChanged}
        />
      )}
      {deleting && <DeleteFightDialog {...input} keys={keys} fight={deleting.fight} title={deleting.title} handover={deleting.handover} {...(deleting.decide ? { onStart: () => close(true) } : {})} onClose={() => close(false)} onDeleted={input.onChanged} />}
    </>
  );
  /** Before the next fight starts; false when it shall not */
  const handOverFirst = (fight: PastFight, title: string) => new Promise<boolean>((decide) => setDeleting({ fight, title, handover: true, decide }));
  return { items, dialogs, handOverFirst, rewardOf, distribute, skip, working: loot.working };
}
