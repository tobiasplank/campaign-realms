/**
 * What the server does by itself about deleted accounts (plan
 * documentation/20261225_plan_account_deletion.md, section 9). The database
 * keeps the deadlines (close, day 14, day 30); here signatures are checked
 * every hour, the list of deleted accounts is kept, and the platform admins
 * hear of it when a deadline is in danger. The alarm runs on its own, so it
 * also speaks when the check is what fails.
 */
import { logApiError } from '../api/errors';
import { looseObject, arr, nullable, num, str, type Parser } from '../api/wire';
import { mailLocale } from '../mail/crownRequest';
import { mailLook } from '../mail/colors';
import { closingAlarmMail } from '../mail/closing';
import { sendMail } from '../mail/send';
import type { ServiceClient } from '../storage/media';
import { createSupabaseServiceClient } from '../supabase';
import { checkFormerRows } from './origins';
import { deletionListFile, mergeDeletionList, readDeletionList, writeDeletionList } from './list';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
export const CHECK_JOB = 'former-rows';
/** One note per kind of trouble, so a new one is told at once */
const alarmJob = (alarm: ClosingAlarm): string => `closing-alarm:${alarm}`;

/** One account that is closing or deleted; numbers only, no content */
export interface ClosingAccount {
  id: string;
  since: string;
  deletedAt: string | null;
  /** Rows no signature check has reached yet */
  unchecked: number;
  /** Rows no DM confirmed yet */
  unconfirmed: number;
}

const overviewWire: Parser<{ user_id: string; closing_since: string; deleted_at: string | null; unchecked: number; unconfirmed: number }[]> = arr(
  looseObject({ user_id: str, closing_since: str, deleted_at: nullable(str), unchecked: num, unconfirmed: num }),
);

/** Accounts on their way out, oldest first; null when they can't be read */
export async function readClosing(service: ServiceClient): Promise<{ accounts: ClosingAccount[]; checkedAt: string | null } | null> {
  const [overview, run] = await Promise.all([service.rpc('closing_overview'), service.from('job_runs').select('finished_at').eq('job', CHECK_JOB).maybeSingle()]);
  if (overview.error || run.error) {
    logApiError('closing', 'Reading the overview failed', overview.error ?? run.error);
    return null;
  }
  const accounts = overviewWire(overview.data).map((row) => ({ id: row.user_id, since: row.closing_since, deletedAt: row.deleted_at, unchecked: row.unchecked, unconfirmed: row.unconfirmed }));
  return { accounts, checkedAt: run.data?.finished_at ?? null };
}

export type ClosingAlarm =
  /** The hour and a bit is long over, and the account is still there */
  | 'notClosed'
  /** Day 7 and signatures nobody checked */
  | 'unchecked'
  /** The check has not finished for two days */
  | 'checkStopped'
  /** Day 30 is over, and the last traces are still there */
  | 'notForgotten'
  /** A deleted account is not on the list outside the database: a backup would bring it back for good */
  | 'notListed'
  /** Lines of that list can't be read: after a backup nobody would know whose they are */
  | 'listBroken';

/** What is wrong, by account and for the check itself. Rows no DM confirmed are normal and no alarm. */
export function closingAlarms(accounts: readonly ClosingAccount[], checkedAt: string | null, now: number, list: readonly ClosingAlarm[] = []): ClosingAlarm[] {
  const found = new Set<ClosingAlarm>(list);
  for (const { since, deletedAt, unchecked } of accounts) {
    const age = now - Date.parse(since);
    if (!deletedAt && age > 6 * HOUR_MS) found.add('notClosed');
    if (unchecked > 0 && age > 7 * DAY_MS) found.add('unchecked');
    const waiting = deletedAt ? now - Date.parse(deletedAt) : 0;
    // Closed late, or again after a backup: a campaign of theirs still has its 14 days from then
    if (age > 31 * DAY_MS && (!deletedAt || waiting > 15 * DAY_MS)) found.add('notForgotten');
    if (unchecked > 0 && waiting > 2 * DAY_MS && (!checkedAt || now - Date.parse(checkedAt) > 2 * DAY_MS)) found.add('checkStopped');
  }
  return [...found].sort();
}

/** What is wrong with the list: an account deleted some hours ago is not on it (also when there is none or it can't be read), or lines of it are broken */
export async function listAlarms(accounts: readonly ClosingAccount[], path: string | null, now: number): Promise<ClosingAlarm[]> {
  const due = accounts.filter(({ deletedAt }) => deletedAt && now - Date.parse(deletedAt) > 3 * HOUR_MS);
  const list = path ? await readDeletionList(path).catch(() => null) : null;
  const alarms: ClosingAlarm[] = due.every(({ id }) => list?.accounts.some((entry) => entry.id === id)) ? [] : ['notListed'];
  return list && list.broken.length > 0 ? [...alarms, 'listBroken'] : alarms;
}

/** A kind nobody was told of yet at once, then again once a week, from day 20 on every day. `told`: kind and time of the last mail */
export const alarmDue = (alarms: readonly ClosingAlarm[], accounts: readonly ClosingAccount[], told: ReadonlyMap<ClosingAlarm, string>, now: number): boolean => {
  const urgent = accounts.some((account) => now - Date.parse(account.since) > 20 * DAY_MS);
  return alarms.some((alarm) => {
    const last = told.get(alarm);
    return !last || now - Date.parse(last) >= (urgent ? 1 : 7) * DAY_MS;
  });
};

/** Keeps the list outside the database and closes again what a backup brought back */
export async function keepDeletionList(service: ServiceClient, accounts: readonly ClosingAccount[], path: string, now: number): Promise<void> {
  const known = await readDeletionList(path);
  if (known.broken.length > 0) console.error('[closing] Lines of the list of deleted accounts can not be read:', known.broken.length);
  const list = mergeDeletionList(known.accounts, accounts.flatMap(({ id, since, deletedAt }) => (deletedAt ? [{ id, since: new Date(since).toISOString() }] : [])), now);
  if (JSON.stringify(list) !== JSON.stringify(known.accounts)) await writeDeletionList(path, { accounts: list, broken: known.broken });
  if (list.length === 0) return;
  const { data, error } = await service.from('profiles').select('id').in('id', list.map((entry) => entry.id)).is('closing_since', null);
  if (error) throw error;
  for (const { id } of data) {
    const since = list.find((entry) => entry.id === id)?.since;
    const again = await service.rpc('begin_closing_account', { p_user_id: id, ...(since ? { p_since: since } : {}) });
    if (again.error) logApiError('closing', 'Closing an account again failed', again.error);
    else console.warn('[closing] An account from a backup is closed again');
  }
}

const finished = async (service: ServiceClient, job: string): Promise<void> => {
  const { error } = await service.from('job_runs').upsert({ job, finished_at: new Date().toISOString() });
  if (error) logApiError('closing', 'Noting a finished run failed', error);
};

async function runCheck(): Promise<void> {
  const service = createSupabaseServiceClient();
  if (!service) return;
  const closing = await readClosing(service);
  const path = deletionListFile();
  if (closing && path) await keepDeletionList(service, closing.accounts, path, Date.now()).catch((err: unknown) => logApiError('closing', 'Keeping the list of deleted accounts failed', err));
  if (await checkFormerRows(service)) await finished(service, CHECK_JOB);
}

/** Mails every platform admin when a deadline is in danger */
export async function raiseAlarm(service: ServiceClient, now: number): Promise<void> {
  const closing = await readClosing(service);
  // When even the overview can't be read, that is the alarm
  const alarms = closing ? closingAlarms(closing.accounts, closing.checkedAt, now, await listAlarms(closing.accounts, deletionListFile(), now)) : (['checkStopped'] satisfies ClosingAlarm[]);
  if (alarms.length === 0) return;
  const notes = await service.from('job_runs').select('job, finished_at').in('job', alarms.map(alarmJob));
  if (notes.error) return logApiError('closing', 'Reading the last alarms failed', notes.error);
  const told = new Map(alarms.flatMap((alarm) => notes.data.flatMap((note) => (note.job === alarmJob(alarm) ? [[alarm, note.finished_at] as const] : []))));
  if (!alarmDue(alarms, closing?.accounts ?? [], told, now)) return;
  console.error('[closing] Deleted accounts need a look:', alarms.join(', '));
  const { data: admins, error } = await service.from('profiles').select('id').eq('is_admin', true).eq('is_banned', false);
  if (error) return logApiError('closing', 'Reading the admins failed', error);
  const sent = await Promise.all(
    admins.map(async ({ id }) => {
      const { data } = await service.auth.admin.getUserById(id);
      const to = data.user?.email;
      return to ? sendMail(closingAlarmMail({ to, locale: mailLocale(data.user?.user_metadata ?? {}), look: mailLook(data.user?.user_metadata), alarms, key: `${new Date(now).toISOString().slice(0, 10)}-${alarms.join('-')}-${id}` })) : false;
    }),
  );
  if (sent.some(Boolean)) await Promise.all(alarms.map((alarm) => finished(service, alarmJob(alarm))));
}

let started = false;
let checking = false;

/** From the server's first request on: the check every hour, the alarm after the first check and then as often, so new trouble is told at once */
export function watchClosing(): void {
  if (started) return;
  started = true;
  const check = async () => {
    if (checking) return;
    checking = true;
    await runCheck()
      .catch((err: unknown) => logApiError('closing', 'The check of former members failed', err))
      .finally(() => {
        checking = false;
      });
  };
  const alarm = () => {
    const service = createSupabaseServiceClient();
    if (service) raiseAlarm(service, Date.now()).catch((err: unknown) => logApiError('closing', 'The alarm about deleted accounts failed', err));
  };
  setInterval(() => void check(), HOUR_MS).unref();
  setInterval(alarm, HOUR_MS).unref();
  // The first check may still put right what the alarm would report
  void check().then(alarm);
}
