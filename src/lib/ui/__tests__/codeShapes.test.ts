import { describe, expect, it } from 'vitest';
import { cleanCode, codeLength, isCodeShape, isOtherText, wholeCode } from '../codeShapes';

describe('cleanCode', () => {
  it('leaves out dashes, spaces and what no longer fits', () => {
    expect(cleanCode('mail', 'abcd-efgh')).toBe('ABCDEFGH');
    expect(cleanCode('mail', ' ab cd\u2013ef')).toBe('ABCDEF');
    expect(cleanCode('recovery', 'ABCD-EFGH-JK')).toBe('ABCDEFGH');
    expect(cleanCode('app', '12a3 456 7')).toBe('123456');
  });

  it('reads look-alikes of invites as the server does', () => {
    expect(cleanCode('invite', 'o1l2i-abcde')).toBe('01121ABCDE');
  });
});

describe('wholeCode', () => {
  it('takes a code with and without its dash', () => {
    expect(wholeCode('mail', 'ABCD-EFGH')).toBe('ABCDEFGH');
    expect(wholeCode('mail', ' abcdefgh\n')).toBe('ABCDEFGH');
    expect(wholeCode('app', '123 456')).toBe('123456');
    expect(wholeCode('invite', 'abcde-fghjk')).toBe('ABCDEFGHJK');
  });

  it('finds it in a sentence', () => {
    expect(wholeCode('mail', 'Dein Code lautet ABCD-EFGH und gilt 10 Minuten.')).toBe('ABCDEFGH');
    expect(wholeCode('app', 'Your code is 123456.')).toBe('123456');
    expect(wholeCode('invite', 'Komm mit: ABCDE-FGHJK bis bald')).toBe('ABCDEFGHJK');
  });

  it('takes the code out of an invite or registration link', () => {
    expect(wholeCode('invite', 'https://example.test/join/ABCDE-FGHJK')).toBe('ABCDEFGHJK');
    expect(wholeCode('invite', 'https://example.test/register?invite=ABCDE-FGHJK&redirect=%2Fdashboard')).toBe('ABCDEFGHJK');
    expect(wholeCode('invite', 'Hier: https://example.test/register?redirect=%2F&invite=ABCDE-FGHJK, viel Spaß')).toBe('ABCDEFGHJK');
  });

  it('takes nothing else', () => {
    expect(wholeCode('mail', 'ABCD')).toBeNull();
    expect(wholeCode('app', '1234567')).toBeNull();
    expect(wholeCode('app', 'abcdef')).toBeNull();
    expect(wholeCode('invite', 'https://example.test/dashboard')).toBeNull();
  });
});

it('tells other texts from parts of a code', () => {
  expect(isOtherText('invite', 'https://campaign.example/dashboard')).toBe(true);
  expect(isOtherText('app', 'Your code comes later')).toBe(true);
  expect(isOtherText('invite', 'ABCDE-')).toBe(false);
  expect(isOtherText('invite', 'https://campaign.example/join/ABCDE-FGHJK')).toBe(false);
  expect(isOtherText('mail', 'ABCD-EFGH')).toBe(false);
});

it('knows its kinds', () => {
  expect(isCodeShape('mail')).toBe(true);
  expect(isCodeShape('toString')).toBe(false);
  expect(codeLength('invite')).toBe(10);
});
