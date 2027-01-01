/**
 * What can be wrong while accounts are deleted (plan
 * documentation/20261225_plan_account_deletion.md, section 9). One list for
 * the server that finds it and the admin page that reads it, so the page
 * knows every kind.
 */
export const CLOSING_ALARMS = [
  /** The three days and a bit are long over, and the account is still there */
  'notClosed',
  /** Day 7 and signatures nobody checked */
  'unchecked',
  /** The check has not finished for two days */
  'checkStopped',
  /** Day 30 is over, and the last traces are still there */
  'notForgotten',
  /** A deleted account is not on the list outside the database: a backup would bring it back for good */
  'notListed',
  /** Lines of that list can't be read: after a backup nobody would know whose they are */
  'listBroken',
] as const;

export type ClosingAlarm = (typeof CLOSING_ALARMS)[number];
