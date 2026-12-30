import { describe, expect, it } from 'vitest';
import { NOTIFICATION_KINDS, isNotificationKind, logSeverityOf, notificationHref, parseClear, parseMarkRead } from '../model';
import { isNotice, withNotice } from '../../ui/notice';
import { confirmRedirectUrl } from '../../auth/confirm';
import { en } from '../../../i18n/en';
import { de } from '../../../i18n/de';

const ID = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';

describe('notifications', () => {
  it('links every kind into the campaign, and nowhere without one', () => {
    for (const kind of NOTIFICATION_KINDS) {
      expect(notificationHref(kind, null, 'abc')).toBeNull();
      expect(notificationHref(kind, 'y73hj5bsbn', 'c0ffee1234')).toMatch(/^\/(campaigns\/y73hj5bsbn|characters\/c0ffee1234)/);
    }
    expect(notificationHref('character_submitted', 'y73hj5bsbn', 'c0ffee1234')).toBe('/campaigns/y73hj5bsbn/characters/c0ffee1234');
    expect(notificationHref('proposal_received', 'y73hj5bsbn', 'c0ffee1234')).toBe('/characters/c0ffee1234#proposal');
    expect(notificationHref('proposal_answered', 'y73hj5bsbn', 'c0ffee1234')).toBe('/campaigns/y73hj5bsbn/characters/c0ffee1234#proposal');
    expect(notificationHref('checkpoint_missed', 'y73hj5bsbn', 'c0ffee1234')).toBe('/characters/c0ffee1234/checkpoints');
    expect(notificationHref('character_approved', 'y73hj5bsbn', 'c0ffee1234')).toBe('/characters/c0ffee1234');
    expect(notificationHref('character_submitted', 'y73hj5bsbn', null)).toBe('/campaigns/y73hj5bsbn/players');
    expect(notificationHref('xp_awarded', 'y73hj5bsbn', 'c0ffee1234')).toBe('/characters/c0ffee1234');
    expect(notificationHref('character_leveled', 'y73hj5bsbn', 'c0ffee1234')).toBe('/campaigns/y73hj5bsbn/characters/c0ffee1234');
    expect(notificationHref('advancement_requested', 'y73hj5bsbn', null)).toBe('/campaigns/y73hj5bsbn/players');
    expect(notificationHref('campaign_log', 'y73hj5bsbn', null, 'error')).toBe('/campaigns/y73hj5bsbn/logs?severity=error');
    expect(notificationHref('campaign_log', 'y73hj5bsbn', null)).toBe('/campaigns/y73hj5bsbn/logs');
  });

  it('reads the severity of log notifications from their subject key', () => {
    expect(logSeverityOf(`log:${ID}:warning`)).toBe('warning');
    expect(logSeverityOf(`log:${ID}:loud`)).toBeNull();
    expect(logSeverityOf('character:abc')).toBeNull();
    expect(logSeverityOf(null)).toBeNull();
  });

  it('accepts only known kinds', () => {
    expect(isNotificationKind('member_joined')).toBe(true);
    expect(isNotificationKind('dragon_attack')).toBe(false);
  });

  it('parses mark-read requests strictly', () => {
    expect(parseMarkRead({ all: true })).toEqual({ all: true });
    expect(parseMarkRead({ ids: [ID, ID] })).toEqual({ ids: [ID] });
    expect(parseMarkRead({ ids: [] })).toBeNull();
    expect(parseMarkRead({ ids: ['1; drop table'] })).toBeNull();
    expect(parseMarkRead({ ids: Array.from({ length: 101 }, () => ID) })).toBeNull();
    expect(parseMarkRead(null)).toBeNull();
  });

  it('parses remove requests strictly', () => {
    expect(parseClear({ ids: [ID, ID] })).toEqual({ ids: [ID] });
    expect(parseClear({ all: true, until: '2026-12-20T10:15:00.123Z' })).toEqual({ all: true, until: '2026-12-20T10:15:00.123Z' });
    expect(parseClear({ all: true, until: '2026-12-20T10:15:00.123456+00:00' })).toEqual({ all: true, until: '2026-12-20T10:15:00.123456+00:00' });
    expect(parseClear({ all: true })).toBeNull();
    expect(parseClear({ all: true, until: 'yesterday' })).toBeNull();
    expect(parseClear({ all: true, until: '2026-13-45T10:15:00Z' })).toBeNull();
    expect(parseClear({ all: true, until: '2026-12-20T10:15:00Z', ids: [ID] })).toBeNull();
    expect(parseClear({ ids: [ID], until: '2026-12-20T10:15:00Z' })).toBeNull();
    expect(parseClear({ all: false })).toBeNull();
    expect(parseClear({ ids: [] })).toBeNull();
    expect(parseClear({ ids: ['1; drop table'] })).toBeNull();
    expect(parseClear({ ids: Array.from({ length: 101 }, () => ID) })).toBeNull();
    expect(parseClear({})).toBeNull();
  });

  it('has a text for every kind in every language', () => {
    for (const dictionary of [en, de]) {
      for (const kind of NOTIFICATION_KINDS) expect(dictionary.notifications.kinds[kind]).toContain('{campaign}');
    }
  });
});

describe('confirmation links', () => {
  it('always carries a query string for the template to extend', () => {
    expect(confirmRedirectUrl('http://localhost:4321', '/join/ABC')).toBe('http://localhost:4321/api/auth/confirm?next=%2Fjoin%2FABC');
  });

  it('shows only known notices', () => {
    expect(isNotice('emailChanged')).toBe(true);
    expect(isNotice('toString')).toBe(false);
    expect(withNotice('/dashboard', 'emailChanged')).toBe('/dashboard?notice=emailChanged');
    expect(withNotice('/join/x?a=1', 'emailChangePartial')).toBe('/join/x?a=1&notice=emailChangePartial');
  });
});
