import { describe, expect, it } from 'vitest';
import { GENERATED_LENGTH, generatePassword } from '../generatePassword';
import { checkPassword, loadCommonWords, type AboutMember, type PasswordKind } from '../passwordRules';

const common = await loadCommonWords();
const ME: AboutMember = { username: 'river_songbird', email: 'anna.kessler84@waldhaus-post.example' };
const check = (password: string, kind: PasswordKind = 'account', about: AboutMember = ME) => checkPassword(password, kind, common, about);
const kinds = (password: string, about?: AboutMember) => check(password, 'account', about).patterns?.map((pattern) => pattern.kind);
const parts = (password: string) => check(password).patterns?.map((pattern) => `${pattern.kind}: ${pattern.part}`);

describe('what a password needs', () => {
  it('asks 12 characters for the account and 16 for the vault', () => {
    expect(check('vR7#mq2Zt!w').length).toBe(false);
    expect(check('vR7#mq2Zt!wK').ok).toBe(true);
    expect(check('vR7#mq2Zt!wK', 'vault').length).toBe(false);
    expect(check('vR7#mq2Zt!wKp9Xd', 'vault').ok).toBe(true);
  });

  it('counts what someone sees as one character', () => {
    expect(checkPassword('🜁🜂🜃🜄🜅🜆🜇🜈', 'account', common).length).toBe(false);
  });

  it('refuses more than the sign-in service reads', () => {
    const long = 'vR7#mq2Zt!wKp9Xd'.repeat(5);
    expect(check(long)).toMatchObject({ tooLong: true, length: false, ok: false });
    expect(check(long, 'vault').tooLong).toBe(false);
    expect(check('x'.repeat(100_000), 'vault')).toMatchObject({ tooLong: true, patterns: null, ok: false });
  });

  it.each([
    ['vr7#mq2zt!wk', { letters: false, digit: true, special: true }],
    ['vRx#mqyZt!wK', { letters: true, digit: false, special: true }],
    ['vR7xmq2Ztuw4K', { letters: true, digit: true, special: false }],
    ['ÄhR7 mq2Ztuw4', { letters: true, digit: true, special: true }],
  ])('looks for letters, a digit and a sign in %s', (password, needs) => {
    expect(check(password)).toMatchObject(needs);
  });

  it('is never fine before the words are there', () => {
    expect(checkPassword('vR7#mq2Zt!wK', 'account', null)).toMatchObject({ patterns: null, ok: false });
    expect(check('').patterns).toBeNull();
  });
});

describe('what is easy to guess', () => {
  it('refuses the examples', () => {
    expect(parts('CampaignRealms2026!')).toEqual(['app: CampaignRealms', 'year: 2026']);
    expect(parts('Start1234567890!')).toEqual(['row: 1234567890']);
    expect(parts('abcDef..')).toEqual(['row: abcDef']);
  });

  it.each(['xK!Qwertz7mBtw', 'xK!9876mBtwLu', 'xK!asdf7mBtwLu', 'xK!1qaz7mBtwLu', 'xK7!@#$mBtwLu', 'xK!7zyxwmBtLu'])('finds the row in %s', (password) => {
    expect(kinds(password)).toContain('row');
  });

  it.each(['xK!7aaaAmBtwLu', 'Xk7!wTXk7!wT'])('finds what repeats in %s', (password) => {
    expect(kinds(password)).toContain('repeat');
  });

  it.each([
    ['xK!mB24.12.84tw', '24.12.84'],
    ['xK!mB241284tw', '241284'],
    ['xK!mB1984-12-24tw', '1984-12-24'],
    ['xK!mB24.12tw', '24.12'],
    ['xK!mB24.Dezembertw', '24.Dezember'],
    ['xK!mB3-4-77tw', '3-4-77'],
  ])('finds the date in %s', (password, part) => {
    expect(parts(password)).toEqual([`date: ${part}`]);
  });

  it('names a year where it stands and leaves other numbers alone', () => {
    expect(parts('xK!mB1984twLu')).toEqual(['year: 1984']);
    expect(kinds('xK!mB7391twLu')).toEqual([]);
    expect(kinds('xK!mB993977twLu')).toEqual([]);
  });

  it('finds the name of the app behind other signs', () => {
    expect(kinds('xK7-C@mp41gn-w')).toEqual(['app']);
    expect(kinds('My R3alm$ 7xKw')).toEqual(['app']);
  });

  it('finds the name and the address of the member', () => {
    expect(parts('xK7!Songbird-wq')).toEqual(['name: Songbird']);
    expect(parts('xK7!K3ssler-wq')).toEqual(['mail: K3ssler']);
    expect(parts('xK7!Waldhaus-wq')).toEqual(['mail: Waldhaus']);
    expect(kinds('xK7!Songbird-wq', {})).toEqual([]);
  });

  it.each(['Willkommen!1!', 'P@ssw0rt!P@ss7', 'Sommer-Winter-1x', 'Abc123Xyz!Qwe'])('refuses %s: little is left beside what is common', (password) => {
    expect(kinds(password)).toEqual(['common']);
  });

  it('refuses a handful of characters in turn', () => {
    expect(kinds('kW7!Wk7!kw!7')).toEqual(['few']);
  });

  it('takes a sentence of unrelated words', () => {
    expect(check('Pferd-Lampe-Kaffee-Wolke-7').ok).toBe(true);
  });
});

describe('the proposed password', () => {
  it('has 20 characters and passes the rules every time', () => {
    for (let round = 0; round < 300; round += 1) {
      const password = generatePassword('vault', common, ME);
      expect(password).toHaveLength(GENERATED_LENGTH);
      expect(check(password, 'vault').ok).toBe(true);
      expect(check(password).ok).toBe(true);
      expect(password).not.toMatch(/[lI1O0o]/);
    }
  });

  it('draws again what the rules refuse', () => {
    let calls = 0;
    const fill = (bytes: Uint8Array<ArrayBuffer>) => {
      calls += 1;
      // First twenty times the same letter, then chance
      if (calls === 1) bytes.fill(0);
      else crypto.getRandomValues(bytes);
    };
    expect(generatePassword('account', common, {}, fill)).not.toBe('a'.repeat(GENERATED_LENGTH));
    expect(calls).toBeGreaterThan(1);
  });

  it('prefers no sign: bytes beyond the last full round are left out', () => {
    let calls = 0;
    const fill = (bytes: Uint8Array<ArrayBuffer>) => {
      calls += 1;
      if (calls % 2 === 1) bytes.fill(255);
      else crypto.getRandomValues(bytes);
    };
    const password = generatePassword('account', common, {}, fill);
    expect(password).toHaveLength(GENERATED_LENGTH);
    // Byte 255 would be the sign at 255 % 68
    expect(password).not.toMatch(/^(.)\1{5}/);
  });
});
