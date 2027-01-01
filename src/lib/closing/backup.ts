/**
 * Warns platform admins when the nightly backup stays away (plan
 * documentation/20261225_plan_account_deletion.md, section 9). Old backups go
 * after 27 days even when no new one comes, as the privacy policy promises, so
 * somebody has to know before the last one is gone. After a good backup the
 * server notes its time in `job_runs`; here only that time is read.
 */
import { logApiError } from '../api/errors';
import { backupAlarmMail } from '../mail/closing';
import type { ServiceClient } from '../storage/media';
import { mailAdmins } from './mailAdmins';

const DAY_MS = 24 * 60 * 60 * 1000;
export const BACKUP_JOB = 'backup';
const ALARM_JOB = 'closing-alarm:noBackup';
const WARN_DAYS = 3;
/** The server deletes what is older, whether a new one came or not */
const GONE_DAYS = 27;

export interface MissingBackup {
  /** The last good backup */
  since: string;
  /** From then on the server has none */
  gone: string;
  /** That moment is over */
  over: boolean;
}

export function missingBackup(last: string, now: number): MissingBackup | null {
  const at = Date.parse(last);
  if (now - at < WARN_DAYS * DAY_MS) return null;
  const gone = at + GONE_DAYS * DAY_MS;
  return { since: new Date(at).toISOString(), gone: new Date(gone).toISOString(), over: now >= gone };
}

/** At once, then once a week, from day 20 on every day. What was told before the last good backup was about another gap. */
export function backupAlarmDue(last: string, told: string | null, now: number): boolean {
  if (!told || Date.parse(told) <= Date.parse(last)) return true;
  return now - Date.parse(told) >= (now - Date.parse(last) > 20 * DAY_MS ? 1 : 7) * DAY_MS;
}

/** Time of the last good backup. Counts from now on where nobody noted one yet, so a server that never does is found out too. */
export async function readLastBackup(service: ServiceClient, now: number): Promise<string> {
  const { data, error } = await service.from('job_runs').select('finished_at').eq('job', BACKUP_JOB).maybeSingle();
  if (error) throw error;
  if (data) return data.finished_at;
  const first = new Date(now).toISOString();
  const started = await service.from('job_runs').upsert({ job: BACKUP_JOB, finished_at: first }, { onConflict: 'job', ignoreDuplicates: true });
  if (started.error) throw started.error;
  return first;
}

export async function raiseBackupAlarm(service: ServiceClient, now: number): Promise<void> {
  const last = await readLastBackup(service, now);
  const missing = missingBackup(last, now);
  if (!missing) return;
  const { data: told, error } = await service.from('job_runs').select('finished_at').eq('job', ALARM_JOB).maybeSingle();
  if (error) throw error;
  if (!backupAlarmDue(last, told?.finished_at ?? null, now)) return;
  console.error('[closing] No good backup since', missing.since);
  const day = new Date(now).toISOString().slice(0, 10);
  if (!(await mailAdmins(service, ({ id, ...admin }) => backupAlarmMail({ ...admin, missing, key: `${day}-${id}` })))) return;
  const noted = await service.from('job_runs').upsert({ job: ALARM_JOB, finished_at: new Date(now).toISOString() });
  if (noted.error) logApiError('closing', 'Noting the alarm about backups failed', noted.error);
}
