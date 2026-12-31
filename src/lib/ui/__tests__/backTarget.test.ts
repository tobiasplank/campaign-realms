import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backPathFromReferrer, pageNameFromTitle, rememberPageName, resolveBackTarget, withoutOwnView } from '../backTarget';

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

describe('withoutOwnView', () => {
  const view = '/campaigns/y73hj5bsbn/characters/tq4n1g4fnj';

  it('takes the campaign instead of its view of the same character', () => {
    for (const path of [view, `${view}/`, `${view}/edit`, `${view}?tab=spells#list`]) expect(withoutOwnView(path, current)).toBe('/campaigns/y73hj5bsbn');
    expect(withoutOwnView(view, `${current}/`)).toBe('/campaigns/y73hj5bsbn');
  });

  it('keeps every other page', () => {
    for (const path of ['/dashboard', '/campaigns/y73hj5bsbn/players', '/campaigns/y73hj5bsbn/characters/tq4n1g4fnk', `${view}x`]) expect(withoutOwnView(path, current)).toBe(path);
    expect(withoutOwnView(view, `${current}/checkpoints`)).toBe(view);
  });
});

describe('resolveBackTarget from an own character', () => {
  afterEach(() => vi.unstubAllGlobals());

  const open = (referrer: string, stored: Record<string, string> = {}) => {
    const kept = new Map(Object.entries({ 'realm-back-owner': 'anna', ...stored }));
    const sessionStorage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) };
    vi.stubGlobal('window', { location: { origin, pathname: current }, sessionStorage });
    vi.stubGlobal('document', { referrer, documentElement: { lang: 'de', dataset: { account: 'anna' } } });
    return { target: resolveBackTarget('/dashboard'), kept };
  };
  const view = '/campaigns/y73hj5bsbn/characters/tq4n1g4fnj';

  it('never leads back to the view that sent the owner here', () => {
    const { target, kept } = open(`${origin}${view}`, { 'realm-page-name:de:/campaigns/y73hj5bsbn': 'Moonfall' });
    expect(target).toEqual({ href: '/campaigns/y73hj5bsbn', name: 'Moonfall' });
    expect(kept.get(`realm-back:${current}`)).toBe('/campaigns/y73hj5bsbn');
  });

  it.each(['/dashboard', '/campaigns/y73hj5bsbn', '/campaigns/y73hj5bsbn/fight'])('leads from %s to the sheet and back there, also after its editor', (from) => {
    const { target, kept } = open(`${origin}${from}`);
    expect(target.href).toBe(from);
    for (const next of [`${origin}${current}/edit`, '']) expect(open(next, Object.fromEntries(kept)).target.href).toBe(from);
  });

  it('does not name the page in the language it was read in before a switch', () => {
    expect(open(`${origin}/campaigns/y73hj5bsbn`, { 'realm-page-name:en:/campaigns/y73hj5bsbn': 'Players' }).target).toEqual({ href: '/campaigns/y73hj5bsbn', name: null });
  });

  it('mends a target stored before', () => {
    expect(open('', { [`realm-back:${current}`]: view }).target.href).toBe('/campaigns/y73hj5bsbn');
    expect(open('', { [`realm-back:${current}`]: '/campaigns/y73hj5bsbn/players' }).target.href).toBe('/campaigns/y73hj5bsbn/players');
  });

  it('knows a page that leads to the view of this character as one that leads here', () => {
    const { target } = open(`${origin}/campaigns/y73hj5bsbn/fight`, { 'realm-back:/campaigns/y73hj5bsbn/fight': view, [`realm-back:${current}`]: '/campaigns/y73hj5bsbn/players' });
    expect(target.href).toBe('/campaigns/y73hj5bsbn/players');
  });
});

describe('resolveBackTarget', () => {
  const campaign = '/campaigns/y73hj5bsbn';
  const fallback = `${campaign}/encounters`;
  let stored: Map<string, string>;
  let account: string | undefined;
  const sessionStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
    key: (index: number) => [...stored.keys()][index] ?? null,
    get length() {
      return stored.size;
    },
  };

  /** Opens `path` in the tab, coming from `from`, and says where its back link leads */
  const visit = (path: string, from: string | null) => {
    vi.stubGlobal('window', { location: { pathname: path, origin }, sessionStorage });
    vi.stubGlobal('document', { title: `Page ${path} | CampaignRealms`, referrer: from ? `${origin}${from}` : '', documentElement: { lang: 'de', dataset: { account } } });
    const { href } = resolveBackTarget(fallback);
    rememberPageName();
    return href;
  };

  beforeEach(() => {
    account = 'anna';
    stored = new Map([['realm-back-owner', 'anna']]);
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

  it('ends when several pages with back links are visited in a circle', () => {
    const pages = ['fight', 'encounters/history', 'documents'].map((page) => `${campaign}/${page}`);
    visit(pages[0]!, `${campaign}/quests`);
    visit(pages[1]!, pages[0]!);
    visit(pages[2]!, pages[1]!);
    let path = pages[0]!;
    let target = visit(path, pages[2]!);
    // Following the links one after another leaves the circle
    for (let steps = 0; pages.includes(target) && steps < 9; steps++) [path, target] = [target, visit(target, path)];
    expect(target).toBe(`${campaign}/quests`);
  });

  it('does not run round in a circle that is stored already', () => {
    stored.set(`realm-back:${campaign}/a`, `${campaign}/b`);
    stored.set(`realm-back:${campaign}/b`, `${campaign}/a`);
    expect(visit(`${campaign}/fight`, `${campaign}/a`)).toBe(`${campaign}/a`);
  });

  it.each([['another account', 'ben'], ['a page seen signed out', undefined]])('forgets origins and names with %s, and nothing else', (_, next) => {
    stored.set('other', '1');
    visit(`${campaign}/quests`, null);
    visit(`${campaign}/fight`, `${campaign}/quests`);
    expect(resolveBackTarget(fallback).name).toBe(`Page ${campaign}/quests`);
    account = next;
    expect(visit('/login', null)).toBe(fallback);
    account = 'anna';
    expect(visit(`${campaign}/fight`, null)).toBe(fallback);
    expect(resolveBackTarget(`${campaign}/quests`)).toEqual({ href: `${campaign}/quests`, name: null });
    expect(stored.get('other')).toBe('1');
  });

  it('falls back when the visitor came back to a page without an earlier origin', () => {
    stored.set(`realm-back:${campaign}/encounters/history`, `${campaign}/fight?x=1`);
    expect(visit(`${campaign}/fight`, `${campaign}/encounters/history`)).toBe(fallback);
  });
});
