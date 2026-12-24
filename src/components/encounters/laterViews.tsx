/**
 * The large views of the encounters pages, each in a file of its own (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8 and S9): a page loads the
 * views of its reader's role and of what it shows, never those of the others.
 * `preloadViews` asks for them while the keys and events load, so nobody
 * waits for them after that.
 */
import Icon from '../base/Icon';
import { later } from '../base/Later';

/** The same sign the views show while their data loads */
const Loading = () => <Icon name="loader" className="animate-spin text-accent" />;

export const DmEncounters = later(() => import('./DmEncounters'), { placeholder: Loading });
export const PlayerEncounters = later(() => import('./PlayerEncounters'), { placeholder: Loading });
export const HistoryEncounters = later(() => import('./HistoryEncounters'), { placeholder: Loading });
export const EncounterRun = later(() => import('./EncounterRun'), { spinner: true });
export const EncounterList = later(() => import('./EncounterList'), { spinner: true });
export const EncounterSummary = later(() => import('./EncounterSummary'), { spinner: true });
export const FightHistory = later(() => import('./FightHistory'), { spinner: true });

/** Asks for the views a page shows first */
export function preloadViews(view: 'list' | 'fight' | 'history', isDm: boolean): void {
  if (view === 'history') {
    HistoryEncounters.preload();
    FightHistory.preload();
    return;
  }
  (isDm ? DmEncounters : PlayerEncounters).preload();
  if (view === 'fight') EncounterRun.preload();
  else if (isDm) EncounterList.preload();
}
