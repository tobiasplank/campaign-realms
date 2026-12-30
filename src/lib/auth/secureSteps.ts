/**
 * Which steps of "Secure your account" are done (redesign, stage 4): those the
 * page's address names, as far as the account's history confirms them. The
 * last change of its kind was made with a browser like this one within a day,
 * and still holds.
 */
import type { SecureStep } from '../ui/settingsWays';
import type { AccountEvent, AccountEventKind } from './accountEvents';
import type { DeviceNames } from './devices';

const DAY_MS = 24 * 60 * 60 * 1000;
const DOES: Record<SecureStep, readonly AccountEventKind[]> = { everywhere: ['signedOutEverywhere'], password: ['passwordChanged'], app: ['appOn', 'appReplaced'], words: ['seedRenewed'] };
const UNDOES: Partial<Record<SecureStep, AccountEventKind>> = { app: 'appOff' };

/** `events` come with the newest first, as `readEvents` gives them */
export function stepsDone(named: readonly SecureStep[], events: readonly AccountEvent[], here: DeviceNames, now = Date.now()): SecureStep[] {
  return named.filter((step) => {
    const last = events.find(({ kind }) => DOES[step].includes(kind) || kind === UNDOES[step]);
    return last !== undefined && DOES[step].includes(last.kind) && last.browser === here.browser && last.system === here.system && last.country === here.country && now - Date.parse(last.at) < DAY_MS;
  });
}
