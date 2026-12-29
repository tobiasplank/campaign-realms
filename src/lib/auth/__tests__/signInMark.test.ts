import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isMarkedOut, markSignedOut, rememberSignIn as watchSignIn, SIGN_IN_MARK_KEY } from '../signInMark';

const ANNA = '0190a1b2-0000-7000-8000-00000000000a';
const BEN = '0190a1b2-0000-7000-8000-00000000000b';

const rememberSignIn = (account: string, fromHistory: boolean) => watchSignIn(account, fromHistory).isOver;

let values: Map<string, string>;
beforeEach(() => {
  values = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());

describe('a page the browser kept', () => {
  it('stays while the account is signed in, also with more of its pages open', () => {
    const isOver = rememberSignIn(ANNA, false);
    rememberSignIn(ANNA, false);
    rememberSignIn(ANNA, true);
    expect(isOver()).toBe(false);
  });

  it('is over once somebody signed out, and stays so after the next sign-in', () => {
    const old = rememberSignIn(ANNA, false);
    markSignedOut();
    expect([old(), isMarkedOut()]).toEqual([true, true]);
    const fresh = rememberSignIn(ANNA, false);
    expect([old(), fresh(), isMarkedOut()]).toEqual([true, false, false]);
  });

  it('is over when another account signed in, also without signing out before', () => {
    const old = rememberSignIn(ANNA, false);
    const fresh = rememberSignIn(BEN, false);
    expect([old(), fresh()]).toEqual([true, false]);
  });

  it('is over as well when the browser built it anew from its cache', () => {
    rememberSignIn(ANNA, false);
    markSignedOut();
    expect(rememberSignIn(ANNA, true)()).toBe(true);
    // It must not pass for a new sign-in
    expect(isMarkedOut()).toBe(true);
    const fresh = rememberSignIn(BEN, false);
    expect([rememberSignIn(ANNA, true)(), fresh()]).toEqual([true, false]);
  });

  it('signing out twice counts once, so a late tab ends no new page', () => {
    markSignedOut();
    const mark = values.get(SIGN_IN_MARK_KEY);
    markSignedOut();
    expect(values.get(SIGN_IN_MARK_KEY)).toBe(mark);
  });

  it('stays when the storage was emptied before it was left, and another page followed', () => {
    const left = watchSignIn(ANNA, false);
    values.clear();
    left.leave();
    const next = rememberSignIn(ANNA, false);
    expect([left.isOver(), next()]).toEqual([false, false]);
    // A real sign-out still ends it
    markSignedOut();
    rememberSignIn(ANNA, false);
    expect(left.isOver()).toBe(true);
  });

  it('stays when another page set the mark anew while it was open', () => {
    const left = watchSignIn(ANNA, false);
    values.clear();
    rememberSignIn(ANNA, false);
    left.leave();
    expect(left.isOver()).toBe(false);
  });

  it('leaving takes over no sign-out and no other account', () => {
    const left = watchSignIn(ANNA, false);
    markSignedOut();
    left.leave();
    expect([left.isOver(), isMarkedOut()]).toEqual([true, true]);
    rememberSignIn(BEN, false);
    left.leave();
    expect(left.isOver()).toBe(true);
  });

  it('stays when nobody can tell', () => {
    const isOver = rememberSignIn(ANNA, false);
    for (const broken of [null, '', 'x', '1-2', '1-2.out.x', '<b>.out']) {
      if (broken === null) values.clear();
      else values.set(SIGN_IN_MARK_KEY, broken);
      expect([broken, isOver()]).toEqual([broken, false]);
    }
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    markSignedOut();
    expect(rememberSignIn(ANNA, false)()).toBe(false);
  });

  it('names no account', () => {
    rememberSignIn(ANNA, false);
    expect(values.get(SIGN_IN_MARK_KEY)).toMatch(/^\d+-\d+\.[0-9a-z]{1,7}$/);
    expect(ANNA).not.toContain(values.get(SIGN_IN_MARK_KEY)!.split('.')[1]);
  });
});
