import { describe, expect, it } from 'vitest';
import { assistantEnabled, assistantStatus } from '../assistant';

const consent = (userId: string, version = 1) => ({ userId, version, createdAt: '2026-12-15T10:00:00Z' });

describe('assistant consent (plan MCP server, M0)', () => {
  it('reads the switch only as a strict true', () => {
    expect(assistantEnabled({ assistant: { enabled: true } })).toBe(true);
    expect(assistantEnabled({ assistant: { enabled: 'true' } })).toBe(false);
    expect(assistantEnabled({ assistant: true })).toBe(false);
    expect(assistantEnabled(null)).toBe(false);
  });

  it('is ready only when switched on and every current member agreed to the current version', () => {
    expect(assistantStatus(true, ['owner', 'a', 'b'], [consent('owner'), consent('a')], true)).toMatchObject({ ready: false, missing: ['b'] });
    expect(assistantStatus(true, ['owner', 'a'], [consent('owner'), consent('a')], false).ready).toBe(true);
    expect(assistantStatus(false, ['owner'], [consent('owner')], true).ready).toBe(false);
    // An older text version counts as not agreed
    expect(assistantStatus(true, ['owner'], [consent('owner', 1)], true, 2)).toMatchObject({ ready: false, missing: ['owner'] });
  });

  it('ignores agreements of former members and counts the owner once', () => {
    const status = assistantStatus(true, ['owner', 'owner', 'a'], [consent('owner'), consent('a'), consent('gone')], true);
    expect(status.members).toEqual(['owner', 'a']);
    expect(status.consents.map((item) => item.userId)).toEqual(['owner', 'a']);
    expect(status.ready).toBe(true);
  });
});
