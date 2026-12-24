/**
 * The running fight, loaded when it is shown (fix plan S8; split from
 * EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9).
 * One loader for Dungeon Masters and players, so the fight page can ask for it
 * ahead (`preload`).
 */
import { later } from '../base/Later';

export default later(() => import('./EncounterRun'), { spinner: true });
