import { describe, expect, it } from 'vitest';
import { backPathFromReferrer, pageNameFromTitle } from '../backTarget';

const origin = 'https://realms.example';
const current = '/characters/tq4n1g4fnj';

describe('backPathFromReferrer', () => {
  it('returns the dashboard and campaign pages', () => {
    expect(backPathFromReferrer(`${origin}/dashboard`, origin, current)).toBe('/dashboard');
    expect(backPathFromReferrer(`${origin}/campaigns/y73hj5bsbn?tab=players#list`, origin, current)).toBe('/campaigns/y73hj5bsbn?tab=players#list');
  });

  it('ignores other sites, the page itself, its editor and other pages', () => {
    expect(backPathFromReferrer('', origin, current)).toBeNull();
    expect(backPathFromReferrer('not a url', origin, current)).toBeNull();
    expect(backPathFromReferrer('https://evil.example/dashboard', origin, current)).toBeNull();
    expect(backPathFromReferrer(`${origin}${current}`, origin, current)).toBeNull();
    expect(backPathFromReferrer(`${origin}${current}/edit`, origin, current)).toBeNull();
    expect(backPathFromReferrer(`${origin}/login?redirect=/dashboard`, origin, current)).toBeNull();
    expect(backPathFromReferrer(`${origin}/characters/new`, origin, current)).toBeNull();
    expect(backPathFromReferrer(`${origin}/dashboards`, origin, current)).toBeNull();
  });
});

describe('pageNameFromTitle', () => {
  it('takes the part before the first separator', () => {
    expect(pageNameFromTitle('Dashboard | Campaign Realms')).toBe('Dashboard');
    expect(pageNameFromTitle('Moonfall | Board')).toBe('Moonfall');
    expect(pageNameFromTitle('Sign in')).toBe('Sign in');
    expect(pageNameFromTitle('  | Campaign Realms')).toBeNull();
  });
});
