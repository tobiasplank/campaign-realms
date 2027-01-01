/**
 * The list of deleted accounts, kept outside the database (plan
 * documentation/20261225_plan_account_deletion.md, section 9): when a backup
 * is put back, accounts deleted since then are there again and are closed
 * once more, with their old deadlines. One line per account: its random id
 * and when the deletion began. A line stays until the last backup that could
 * hold the account is gone.
 *
 * Configuration (server environment):
 *   DELETION_LIST_FILE   path of the file, on another disk than the database;
 *                        the deploy sets it (.github/workflows/deploy.yml)
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isUuid } from '../validate';

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Day 30, and 30 days until the last backup is deleted: usually they go after
 * 14, and later only while no new one succeeds (privacy policy, backups). The
 * backup scripts stop at 28 days, which leaves room for a job that runs late.
 */
export const LIST_DAYS = 60;

export interface DeletedAccount {
  id: string;
  since: string;
}

const isMoment = (text: string | undefined): text is string => text !== undefined && /^\d{4}-\d{2}-\d{2}T/.test(text) && !Number.isNaN(Date.parse(text));

/** What the file holds: the accounts, and lines that can't be read. Those may be an account, so they stay and raise an alarm. */
export interface DeletionList {
  accounts: DeletedAccount[];
  broken: string[];
}

export function parseDeletionList(text: string): DeletionList {
  const list: DeletionList = { accounts: [], broken: [] };
  for (const line of text.split('\n').map((entry) => entry.trim())) {
    if (!line) continue;
    const [id, since, ...rest] = line.split(' ');
    if (isUuid(id) && isMoment(since) && rest.length === 0) list.accounts.push({ id, since });
    else list.broken.push(line);
  }
  return list;
}

/** Known accounts and new ones, without those no backup holds any more */
export function mergeDeletionList(known: readonly DeletedAccount[], deleted: readonly DeletedAccount[], now: number): DeletedAccount[] {
  const byId = new Map([...known, ...deleted].map((entry) => [entry.id, entry]));
  return [...byId.values()].filter((entry) => Date.parse(entry.since) > now - LIST_DAYS * DAY_MS).sort((a, b) => a.id.localeCompare(b.id));
}

export const formatDeletionList = ({ accounts, broken }: DeletionList): string => [...accounts.map(({ id, since }) => `${id} ${since}`), ...broken].map((line) => `${line}\n`).join('');

export const deletionListFile = (): string | null => {
  const value = typeof process !== 'undefined' ? process.env.DELETION_LIST_FILE : undefined;
  const path = value || import.meta.env.DELETION_LIST_FILE;
  return typeof path === 'string' && path.trim() ? path.trim() : null;
};

/** The stored list; empty when there is no file yet. Throws when it can't be read. */
export async function readDeletionList(path: string): Promise<DeletionList> {
  try {
    return parseDeletionList(await readFile(path, 'utf8'));
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return { accounts: [], broken: [] };
    throw err;
  }
}

/** Written beside and moved over it, so a crash never leaves half a list */
export async function writeDeletionList(path: string, list: DeletionList): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const draft = `${path}.new`;
  await writeFile(draft, formatDeletionList(list), { mode: 0o600 });
  await rename(draft, path);
}
