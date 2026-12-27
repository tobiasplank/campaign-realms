import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backPathFromReferrer, pageNameFromTitle, resolveBackTarget } from '../backTarget';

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
    expect(pageNameFromTitle('Dashboard | CampaignRealms')).toBe('Dashboard');
    expect(pageNameFromTitle('Moonfall | Board')).toBe('Moonfall');
    expect(pageNameFromTitle('Sign in')).toBe('Sign in');
    expect(pageNameFromTitle('  | CampaignRealms')).toBeNull();
  });
});

describe('resolveBackTarget', () => {
  const campaign = '/campaigns/y73hj5bsbn';
  const fallback = `${campaign}/encounters`;
  let stored: Map<string, string>;

  /** Opens `path` in the tab, coming from `from`, and says where its back link leads */
  const visit = (path: string, from: string | null) => {
    vi.stubGlobal('window', { location: { pathname: path, origin } });
    vi.stubGlobal('document', { referrer: from ? `${origin}${from}` : '' });
    return resolveBackTarget(fallback).href;
  };

  beforeEach(() => {
    stored = new Map();
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('leads to the page the visitor came from, also after a reload', () => {
    expect(visit(`${campaign}/fight`, `${campaign}/quests?quest=1`)).toBe(`${campaign}/quests?quest=1`);
    expect(visit(`${campaign}/fight`, null)).toBe(`${campaign}/quests?quest=1`);
  });

  it('falls back when nothing is known', () => {
    expect(visit(`${campaign}/fight`, null)).toBe(fallback);
  });

  it('keeps the earlier origin when the visitor came back, so two pages never send to and fro', () => {
    visit(`${campaign}/fight`, `${campaign}/quests`);
    expect(visit(`${campaign}/encounters/history`, `${campaign}/fight`)).toBe(`${campaign}/fight`);
    expect(visit(`${campaign}/fight`, `${campaign}/encounters/history`)).toBe(`${campaign}/quests`);
  });

  it('falls back when the visitor came back to a page without an earlier origin', () => {
    stored.set(`realm-back:${campaign}/encounters/history`, `${campaign}/fight?x=1`);
    expect(visit(`${campaign}/fight`, `${campaign}/encounters/history`)).toBe(fallback);
  });
});
