/**
 * Browser side of deleting an account and of what follows in a campaign
 * (plan documentation/20261225_plan_account_deletion.md): the routes.
 */
import { fetchWire } from '../api/client';
import { arr, bool, looseObject, nullable, num, obj, oneOf, str, type Parser } from '../api/wire';
import { ServerMessageError } from '../ui/serverMessage';
import { isObject } from '../validate';
import { CLOSING_ALARMS, type ClosingAlarm } from './alarms';
import type { MissingBackup } from './backup';

/** The last traces go this many days after the deletion (the database keeps the deadline) */
export const FORGET_DAYS = 30;

/** An own campaign, as the warning before the deletion shows it */
export interface OwnCampaign {
  id: string;
  publicId: string;
  title: string;
  deputyId: string | null;
  /** Its cover, or the painting it has instead */
  picture: string | null;
  others: {
    id: string;
    name: string;
    role: 'dm' | 'player' | 'guest';
    /** Neither suspended nor deleting their account as well */
    mayOwn: boolean;
    /** Holds the current key for what only DMs read, or there is none */
    readsSecrets: boolean;
  }[];
}

const failure = (status: number, message: string | undefined) => new ServerMessageError(message ?? '', status);
const URL_USER = '/api/user/closing';
const URL_ADMIN = '/api/admin/users/closing';

const ownCampaignWire: Parser<OwnCampaign> = obj({
  id: str,
  publicId: str,
  title: str,
  deputyId: nullable(str),
  picture: nullable(str),
  others: arr(obj({ id: str, name: str, role: oneOf(['dm', 'player', 'guest'] as const), mayOwn: bool, readsSecrets: bool })),
});

export const fetchOwnCampaigns = (): Promise<{ campaigns: OwnCampaign[]; needsPassword: boolean }> =>
  fetchWire(URL_USER, undefined, looseObject({ campaigns: arr(ownCampaignWire), needsPassword: bool }), failure);

/** The server wants a code: of the app, or the one it just sent by mail */
export class CodeAskedError extends ServerMessageError {
  constructor(
    message: string,
    status: number,
    readonly factor: 'app' | 'mail',
  ) {
    super(message, status);
  }
}

/**
 * Deletes the account, as long as the campaigns go to `heirs` (by campaign,
 * null: nobody). Without them it only asks whether the account may be deleted
 * with this password and code.
 */
export const deleteAccount = async (password: string, code: string, heirs?: Readonly<Record<string, string | null>>): Promise<void> => {
  await fetchWire(URL_USER, { method: 'POST', body: JSON.stringify(heirs ? { password, code, heirs } : { password, code, check: true }) }, looseObject({}), (status, message, body) =>
    isObject(body) && body.requiresMfa === true ? new CodeAskedError(message ?? '', status, body.factor === 'mail' ? 'mail' : 'app') : failure(status, message),
  );
};

/** Our server could not learn from the database whether the deletion began */
export const UNCLEAR_STATUS = 504;

/**
 * Our server said no to the deletion, in its own words. Anything else, a
 * broken connection or an answer from in between, leaves open whether it
 * began; so does a session that is gone after such a try (`unclear`), because
 * a deletion ends it.
 */
export const wasRefused = (err: unknown, unclear: boolean): boolean =>
  err instanceof ServerMessageError && err.message !== '' && err.status !== UNCLEAR_STATUS && !(unclear && (err.status === 401 || err.status === 403));

export interface ClosingList {
  accounts: { id: string; name: string | null; since: string; deletedAt: string | null; unchecked: number; unconfirmed: number }[];
  checkedAt: string | null;
  alarms: ClosingAlarm[];
  /** When the nightly backup stays away */
  backup: MissingBackup | null;
}

export const fetchClosingAccounts = (): Promise<ClosingList> =>
  fetchWire(
    URL_ADMIN,
    undefined,
    looseObject({
      accounts: arr(obj({ id: str, name: nullable(str), since: str, deletedAt: nullable(str), unchecked: num, unconfirmed: num })),
      checkedAt: nullable(str),
      alarms: arr(oneOf(CLOSING_ALARMS)),
      backup: nullable(obj({ since: str, gone: str, over: bool })),
    }),
    failure,
  );

export const reopenAccount = async (userId: string): Promise<void> => {
  await fetchWire(URL_ADMIN, { method: 'POST', body: JSON.stringify({ userId }) }, looseObject({}), failure);
};

/** A campaign whose owner is gone; `mayFrom` is null for who can never take it over */
export interface Takeover {
  endsAt: string;
  mayFrom: string | null;
}

export const takeOverCampaign = async (campaignId: string): Promise<void> => {
  await fetchWire(`/api/campaigns/${campaignId}/takeover`, { method: 'POST', body: '{}' }, looseObject({}), failure);
};
