/**
 * Slows down guessing of passwords and codes ([SEC-10]). Only wrong tries
 * count, and nobody can lock an account for its owner: devices the account
 * knows have a count of their own. A try is taken before it is checked, so
 * many at once count too, and given back when it was right or got no answer.
 *
 * Kept in the server process on purpose: nothing about who signs in from
 * where reaches the database or its backups. Accounts and addresses are kept
 * only as digests with a secret of this process, at most an hour. Server only.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import type { APIContext } from 'astro';
import { knownDevice } from './devices';

const MINUTE_MS = 60 * 1000;
/** Above this many counted places the oldest go, so made-up names can't fill the memory */
const PLACES_MAX = 50_000;
/** Wrong tries are forgotten this often, also when nobody tries again */
const SWEEP_MS = MINUTE_MS;
/** No try is kept longer than an hour (privacy policy), the wait for the next sweep included */
const KEPT_MS = 60 * MINUTE_MS - SWEEP_MS;

interface Rule {
  tries: number;
  minutes: number;
}

/**
 * `near`: one device or connection on one account. `address`: one connection
 * over all accounts that don't know the device; people at one table share it. `account`: all devices
 * together that the account doesn't know.
 */
const RULES = {
  password: { near: { tries: 10, minutes: 15 }, address: { tries: 50, minutes: 15 }, account: { tries: 100, minutes: 60 } },
  code: { near: { tries: 5, minutes: 15 }, address: null, account: { tries: 10, minutes: 60 } },
} as const satisfies Record<string, { near: Rule; address: Rule | null; account: Rule }>;

export type GuessKind = keyof typeof RULES;

/** Where a try comes from */
export interface Visitor {
  /** Digest of a device the account knows */
  device: string | null;
  /** The visitor's connection; null when the proxy names none */
  address: string | null;
}

export type Guess =
  /** `here`: this device or connection waits; `account`: every device the account doesn't know */
  | { refused: 'here' | 'account' }
  | {
      refused: null;
      /** It was right: forgets the wrong ones of this device or connection on this account */
      right: () => void;
      /** Nobody checked it */
      unchecked: () => void;
    };

/** Settings of a signed-in account ask for the password again: one count per account, apart from the sign-in */
export const IN_SETTINGS: Visitor = { device: 'settings', address: null };

export class GuessLimit {
  private readonly secret = randomBytes(32);
  /** Times of the wrong tries by place, the place used last at the end */
  private readonly places = new Map<string, number[]>();

  private sweeping: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly placesMax = PLACES_MAX) {}

  /** How many places it remembers */
  get size(): number {
    return this.places.size;
  }

  take(kind: GuessKind, account: string, { device, address }: Visitor, now = Date.now()): Guess {
    const rules = RULES[kind];
    const near = device ?? address;
    const counted: { place: string; rule: Rule; whom: 'here' | 'account' }[] = [];
    if (near) counted.push({ place: this.placeOf(kind, 'near', account, device ? 'device' : 'address', near), rule: rules.near, whom: 'here' });
    if (!device && address && rules.address) counted.push({ place: this.placeOf(kind, 'address', address), rule: rules.address, whom: 'here' });
    if (!device) counted.push({ place: this.placeOf(kind, 'account', account), rule: rules.account, whom: 'account' });

    for (const { place, rule, whom } of counted) {
      const recent = (this.places.get(place) ?? []).filter((time) => now - time < rule.minutes * MINUTE_MS);
      if (recent.length >= rule.tries) return { refused: whom };
    }
    for (const { place, rule } of counted) {
      const recent = (this.places.get(place) ?? []).filter((time) => now - time < rule.minutes * MINUTE_MS);
      this.places.delete(place);
      this.places.set(place, [...recent, now]);
    }
    this.makeRoom();
    this.sweepLater();

    const giveBack = () => {
      for (const { place } of counted) {
        const times = this.places.get(place);
        const at = times?.indexOf(now) ?? -1;
        if (!times || at < 0) continue;
        if (times.length === 1) this.places.delete(place);
        else this.places.set(place, times.toSpliced(at, 1));
      }
    };
    return {
      refused: null,
      unchecked: giveBack,
      right: () => {
        giveBack();
        if (near) this.places.delete(counted[0].place);
      },
    };
  }

  private placeOf(...parts: string[]): string {
    return createHmac('sha256', this.secret).update(JSON.stringify(parts)).digest('base64url');
  }

  /** Runs only while something is kept, and never keeps the process alive */
  private sweepLater(): void {
    if (this.sweeping || this.places.size === 0) return;
    this.sweeping = setTimeout(() => {
      this.sweeping = null;
      this.sweep(Date.now());
      this.sweepLater();
    }, SWEEP_MS);
    this.sweeping.unref();
  }

  private sweep(now: number): void {
    for (const [place, times] of this.places) {
      const kept = times.filter((time) => now - time < KEPT_MS);
      if (kept.length === 0) this.places.delete(place);
      else if (kept.length < times.length) this.places.set(place, kept);
    }
  }

  /** The map keeps the order of use, so the first ones are the oldest */
  private makeRoom(): void {
    if (this.places.size <= this.placesMax) return;
    let over = this.places.size - Math.floor(this.placesMax * 0.9);
    for (const place of this.places.keys()) {
      if (over-- <= 0) break;
      this.places.delete(place);
    }
  }
}

const limit = new GuessLimit();

/** Takes one try; the caller checks only when it isn't refused, and says how it went */
export const takeGuess = (kind: GuessKind, account: string, visitor: Visitor): Guess => limit.take(kind, account.trim().toLowerCase(), visitor);

/**
 * The connection an address stands for: an IPv6 visitor holds a whole /64
 * network, so its single addresses say nothing. Null for anything else.
 */
export function connectionOf(value: string | null): string | null {
  const address = (value ?? '').trim().toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address)?.[1];
  if (mapped) return isIP(mapped) ? mapped : null;
  if (isIP(address) === 4) return address;
  if (isIP(address) !== 6 || address.includes('%')) return null;
  const [head, tail] = address.split('::');
  const start = head ? head.split(':') : [];
  // An IPv4 ending stands for two groups; it lies outside the network part
  const end = tail ? tail.replace(/\d+\.\d+\.\d+\.\d+$/, '0:0').split(':') : [];
  const groups = tail === undefined ? start : [...start, ...Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

let toldMissing = false;

/**
 * Where the request comes from. Cloudflare names the visitor in this header
 * and our proxies pass it on; `X-Forwarded-For` holds only addresses of our
 * own network. Without it nobody is counted by connection, or everybody would
 * share one: the limit per account still holds.
 */
export async function visitorOf(context: Pick<APIContext, 'cookies' | 'request'>, userId: string | null): Promise<Visitor> {
  const address = connectionOf(context.request.headers.get('cf-connecting-ip'));
  if (!address && !toldMissing && import.meta.env.PROD) {
    toldMissing = true;
    console.warn('[auth] The proxy names no visitor address: wrong tries count per account only');
  }
  return { device: userId ? await knownDevice(context, userId) : null, address };
}
