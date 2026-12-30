import { describe, expect, it } from 'vitest';
import { campaignApprovalMode, parseApprovalMode, withApprovalMode } from '../approvalMode';

describe('when characters wait for approval', () => {
  it('is only for rule violations unless the campaign chose otherwise', () => {
    for (const settings of [null, undefined, {}, { approval: 'never' }, { units: 'metric' }]) expect(campaignApprovalMode(settings)).toBe('violations');
    expect(campaignApprovalMode({ approval: 'always' })).toBe('always');
  });

  it('accepts only the offered modes', () => {
    expect([parseApprovalMode('always'), parseApprovalMode('violations'), parseApprovalMode('off'), parseApprovalMode(true)]).toEqual(['always', 'violations', undefined, undefined]);
  });

  it('keeps the other module options', () => {
    expect(withApprovalMode({ units: 'metric' }, 'always')).toEqual({ units: 'metric', approval: 'always' });
    expect(withApprovalMode({ units: 'metric', approval: 'always' }, 'violations')).toEqual({ units: 'metric' });
    expect(withApprovalMode(null, 'violations')).toEqual({});
  });
});
