import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mailLook } from '../../mail/colors';
import { backupAlarmMail } from '../../mail/closing';
import type { ServiceClient } from '../../storage/media';
import { backupAlarmDue, missingBackup, raiseBackupAlarm, readLastBackup } from '../backup';

const sent = vi.hoisted(() => vi.fn());
vi.mock('../../mail/send', () => ({ sendMail: sent }));

const NOW = Date.parse('2027-02-01T12:00:00.000Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

/** `job_runs` and one admin */
function server(rows: Record<string, string>) {
  const runs = {
    select: () => ({ eq: (_: string, job: string) => ({ maybeSingle: async () => ({ data: rows[job] ? { finished_at: rows[job] } : null, error: null }) }) }),
    upsert: async (row: { job: string; finished_at: string }, how?: { ignoreDuplicates?: boolean }) => {
      if (!(how?.ignoreDuplicates && rows[row.job])) rows[row.job] = row.finished_at;
      return { error: null };
    },
  };
  const profiles = { select: () => ({ eq: () => ({ eq: async () => ({ data: [{ id: 'admin' }], error: null }) }) }) };
  const auth = { admin: { getUserById: async () => ({ data: { user: { email: 'admin@example.test', user_metadata: { locale: 'de' } } } }) } };
  return { from: (table: string) => (table === 'job_runs' ? runs : profiles), auth } as unknown as ServiceClient;
}

beforeEach(() => {
  sent.mockReset().mockResolvedValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('a nightly backup that stays away', () => {
  it('counts after three days and names the day the last one goes', () => {
    expect(missingBackup(ago(2.9), NOW)).toBeNull();
    expect(missingBackup(ago(3), NOW)).toEqual({ since: ago(3), gone: ago(-24), over: false });
    expect(missingBackup(ago(27), NOW)?.over).toBe(true);
  });

  it('is told at once, then weekly, and daily from day 20 on', () => {
    expect(backupAlarmDue(ago(3), null, NOW)).toBe(true);
    expect(backupAlarmDue(ago(9), ago(6), NOW)).toBe(false);
    expect(backupAlarmDue(ago(10), ago(7), NOW)).toBe(true);
    expect(backupAlarmDue(ago(21), ago(1), NOW)).toBe(true);
    // The last mail was about a gap that a backup has ended since
    expect(backupAlarmDue(ago(3), ago(4), NOW)).toBe(true);
  });

  it('counts from the first look where the server never noted one', async () => {
    const rows: Record<string, string> = {};
    expect(await readLastBackup(server(rows), NOW)).toBe(ago(0));
    await raiseBackupAlarm(server(rows), NOW + 2 * 86_400_000);
    expect(sent).not.toHaveBeenCalled();
    await raiseBackupAlarm(server(rows), NOW + 3 * 86_400_000);
    expect(sent).toHaveBeenCalledOnce();
  });

  it('mails the admins once, and again when no mail left', async () => {
    const rows: Record<string, string> = { backup: ago(4) };
    sent.mockResolvedValueOnce(false);
    await raiseBackupAlarm(server(rows), NOW);
    await raiseBackupAlarm(server(rows), NOW);
    await raiseBackupAlarm(server(rows), NOW);
    expect(sent).toHaveBeenCalledTimes(2);
    rows.backup = ago(0);
    await raiseBackupAlarm(server(rows), NOW);
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('is a mail with its own words, with both dates and what to do', () => {
    const write = (days: number) => backupAlarmMail({ to: 'admin@example.test', locale: 'de', look: mailLook({}), missing: missingBackup(ago(days), NOW)!, key: 'x' });
    expect(write(5).text).toContain('Seit dem 27. Januar 2027');
    expect(write(5).text).toContain('ab dem 23. Februar 2027');
    expect(write(5).text.split('\n\n')).toHaveLength(4);
    expect(write(30).text).toContain('seit dem 29. Januar 2027');
    expect(write(30).text).not.toMatch(/closing\.|\{/);
  });
});
