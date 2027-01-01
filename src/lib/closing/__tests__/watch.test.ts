import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ServiceClient } from '../../storage/media';
import { closingAlarmMail } from '../../mail/closing';
import { mergeDeletionList, parseDeletionList, readDeletionList, writeDeletionList } from '../list';
import { alarmDue, closingAlarms, keepDeletionList, listAlarms, type ClosingAccount } from '../watch';
import { mailLook } from '../../mail/colors';

const NOW = Date.parse('2027-02-01T12:00:00.000Z');
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const [A, B] = ['01900000-0000-7000-8000-00000000000a', '01900000-0000-7000-8000-00000000000b'];
const account = (days: number, change: Partial<ClosingAccount> = {}): ClosingAccount => ({ id: A, since: ago(days), begunAt: ago(days - 3), deletedAt: ago(days - 0.05), unchecked: 0, unconfirmed: 0, ...change });

describe('the alarm', () => {
  it('is silent while everything runs, also with rows no DM confirmed', () => {
    expect(closingAlarms([account(20, { unconfirmed: 9 }), account(0.1, { deletedAt: null, unchecked: 4 })], ago(0.1), NOW)).toEqual([]);
  });

  it('names each kind of trouble once', () => {
    // Three days to change one's mind, then a good hour
    expect(closingAlarms([account(3.2, { begunAt: null, deletedAt: null }), account(3.2, { deletedAt: null })], ago(0), NOW)).toEqual([]);
    expect(closingAlarms([account(3.3, { begunAt: null, deletedAt: null })], ago(0), NOW)).toEqual(['notClosed']);
    expect(closingAlarms([account(3.3, { deletedAt: null }), account(5, { deletedAt: null })], ago(0), NOW)).toEqual(['notClosed']);
    // Closed again after a backup was put back
    expect(closingAlarms([account(9, { begunAt: ago(0.1), deletedAt: null })], ago(0), NOW)).toEqual([]);
    expect(closingAlarms([account(8, { unchecked: 1 })], ago(0), NOW)).toEqual(['unchecked']);
    expect(closingAlarms([account(4, { unchecked: 1 })], ago(3), NOW)).toEqual(['checkStopped']);
    expect(closingAlarms([account(4, { unchecked: 1 })], null, NOW)).toEqual(['checkStopped']);
    expect(closingAlarms([account(32)], ago(0), NOW)).toEqual(['notForgotten']);
    // Closed again after a backup was put back: its campaign has 14 days from then
    expect(closingAlarms([account(40, { deletedAt: ago(14) })], ago(0), NOW)).toEqual([]);
    expect(closingAlarms([account(40, { deletedAt: ago(16) })], ago(0), NOW)).toEqual(['notForgotten']);
    expect(closingAlarms([account(2)], ago(0), NOW, ['notListed'])).toEqual(['notListed']);
  });

  it('comes once a week, and every day from day 20 on', () => {
    const told = (days: number) => new Map([['unchecked', ago(days)] as const]);
    expect(alarmDue(['unchecked'], [account(8)], new Map(), NOW)).toBe(true);
    expect(alarmDue(['unchecked'], [account(8)], told(2), NOW)).toBe(false);
    expect(alarmDue(['unchecked'], [account(8)], told(7), NOW)).toBe(true);
    expect(alarmDue(['unchecked'], [account(21)], told(1), NOW)).toBe(true);
    expect(alarmDue(['unchecked'], [account(21)], told(0.5), NOW)).toBe(false);
  });

  it('tells of another kind of trouble at once', () => {
    expect(alarmDue(['notListed', 'unchecked'], [account(8)], new Map([['unchecked', ago(0.1)]]), NOW)).toBe(true);
  });

  it('is a mail in the admin’s language that names nobody', () => {
    const mail = closingAlarmMail({ to: 'admin@example.test', locale: 'de', look: mailLook({}), alarms: ['unchecked', 'notForgotten'], key: '2027-02-01-x' });
    expect(mail.idempotencyKey).toBe('closing-alarm-2027-02-01-x');
    expect(mail.text.split('\n\n')).toHaveLength(4);
    expect(mail.text).not.toContain('closing.alarm');
    expect(mail.text).not.toContain(A);
  });
});

describe('the list of deleted accounts', () => {
  let folder = '';
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'realm-closing-'));
  });
  afterAll(() => rm(folder, { recursive: true }));

  it('is missed when it is not set up, can’t be read or lacks an account deleted hours ago', async () => {
    const path = join(folder, 'missed', 'deleted.txt');
    expect(await listAlarms([account(2)], null, NOW)).toEqual(['notListed']);
    expect(await listAlarms([account(2)], path, NOW)).toEqual(['notListed']);
    expect(await listAlarms([account(2)], folder, NOW)).toEqual(['notListed']);
    expect(await listAlarms([account(2, { deletedAt: null }), account(0.1)], path, NOW)).toEqual([]);
    await writeDeletionList(path, { accounts: [{ id: A, since: ago(2) }], broken: [] });
    expect(await listAlarms([account(2)], path, NOW)).toEqual([]);
    expect(await listAlarms([account(2), account(2, { id: B })], path, NOW)).toEqual(['notListed']);
    await writeDeletionList(path, { accounts: [{ id: A, since: ago(2) }], broken: ['half a li'] });
    expect(await listAlarms([account(2)], path, NOW)).toEqual(['listBroken']);
  });

  it('keeps lines it can’t read apart and drops what no backup holds any more', () => {
    expect(parseDeletionList(`${A} ${ago(3)}\nx ${ago(3)}\n${B} soon\n${B} ${ago(1)} more\n\n`)).toEqual({ accounts: [{ id: A, since: ago(3) }], broken: [`x ${ago(3)}`, `${B} soon`, `${B} ${ago(1)} more`] });
    expect(mergeDeletionList([{ id: B, since: ago(61) }, { id: A, since: ago(3) }], [{ id: B, since: ago(59) }], NOW)).toEqual([{ id: A, since: ago(3) }, { id: B, since: ago(59) }]);
  });

  it('is empty without a file and comes back as written', async () => {
    const path = join(folder, 'deep', 'list');
    expect(await readDeletionList(path)).toEqual({ accounts: [], broken: [] });
    await writeDeletionList(path, { accounts: [{ id: A, since: ago(3) }], broken: [] });
    expect(await readFile(path, 'utf8')).toBe(`${A} ${ago(3)}\n`);
    // A folder in place of the file can't be read: that is no empty list
    await expect(readDeletionList(folder)).rejects.toThrow();
  });

  it('closes an account again that a backup brought back, with its old date', async () => {
    const path = join(folder, 'back');
    await writeFile(path, `${B} ${ago(5)}\n${B} so\n`);
    const rpc = vi.fn(async () => ({ error: null }));
    const service = { from: () => ({ select: () => ({ in: () => ({ is: () => ({ is: async () => ({ data: [{ id: B }], error: null }) }) }) }) }), rpc } as unknown as ServiceClient;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await keepDeletionList(service, [account(2), account(0, { deletedAt: null, id: B })], path, NOW);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('begin_closing_account', { p_user_id: B, p_since: ago(5) });
    const list = await readDeletionList(path);
    expect(list.accounts.map((entry) => entry.id)).toEqual([A, B]);
    // What can't be read stays where it is, and the log says how much, never what
    expect(list.broken).toEqual([`${B} so`]);
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.any(String), 1);
  });
});
