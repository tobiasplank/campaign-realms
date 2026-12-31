/**
 * What the views of the planning share: the symbols of the kinds, the picture
 * of a folder and the words about its day (redesign, plan
 * 20261230_plan_redesign_foundation.md).
 */
import Icon, { type IconName } from '../base/Icon';
import Artwork from '../base/Artwork';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { campaignBanner } from '../../lib/art';
import { planDay, type PlanEntryType, type PlanFolderPayload } from '../../lib/planning/entry';
import { shortDay } from '../../lib/ui/dayDividers';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/writing.css';

export type PlanLabels = TranslationDictionary['planning'];

export const ENTRY_ICONS: Record<PlanEntryType, IconName> = {
  scene: 'castle',
  encounter: 'swords',
  npc: 'user',
  place: 'map-pin',
  puzzle: 'brain',
  note: 'notebook',
};

/** The painted landscape a folder carries, or a sign: hourglass while it is played, a day, a collection */
export function FolderPicture({ folder, running }: { folder: PlanFolderPayload; running: boolean }) {
  const picture = folder.picture ? campaignBanner(folder.picture) : null;
  if (picture) {
    return (
      <span className="realm-picture-rows__picture relative block overflow-hidden">
        <Artwork id={picture} sizes="8rem" className="absolute inset-0 h-full w-full object-cover" />
      </span>
    );
  }
  return (
    <span className="realm-plan-sign">
      <Icon name={running ? 'hourglass' : folder.plannedDate ? 'calendar' : 'folder'} />
    </span>
  );
}

/** "today", "tomorrow", else "9 January" */
export function planDayName(date: string, lang: Locale, now = new Date()): string {
  const day = planDay(date);
  const ahead = Math.round((day.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  return ahead === 0 || ahead === 1 ? new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(ahead, 'day') : shortDay(day, lang, now);
}

export const entryCount = (count: number, t: PlanLabels): string => (count === 1 ? t.entriesOne : formatMessage(t.entries, { count }));
