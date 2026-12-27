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
import type { PastFight } from '../../lib/encounters/pastFights';
import { saveReportEdit, type OpenReport } from '../../lib/encounters/reports';
import type { ContentSource } from '../../lib/rules/srd521/content';
import type { CharacterPicture } from './useCharacterPortraits';

// Loaded when they are shown (fix plan S8)
const DeleteFightDialog = later(() => import('./DeleteFightDialog'));
const EditFightDialog = later(() => import('./EditFightDialog'));

export interface FightManagerInput {
  dictionary: TranslationDictionary;
  lang: Locale;
  campaignId: string;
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

export function useFightManager(input: FightManagerInput): { items: (fight: PastFight, report: OpenReport | undefined, unconfirmed: boolean) => ActionMenuItem[]; dialogs: ReactNode; handOverFirst: (fight: PastFight, title: string) => Promise<boolean> } {
  const { dictionary, keys } = input;
  const t = dictionary.encounters.manage;
  const [editing, setEditing] = useState<OpenReport | null>(null);
  const [deleting, setDeleting] = useState<{ fight: PastFight; title: string; handover?: true; decide?: (start: boolean) => void } | null>(null);
  const items = (fight: PastFight, report: OpenReport | undefined, unconfirmed: boolean): ActionMenuItem[] =>
    input.isDm && keys
      ? [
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
  return { items, dialogs, handOverFirst };
}
