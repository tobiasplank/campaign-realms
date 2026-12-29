import { afterEach, describe, expect, it, vi } from 'vitest';
import { backPathFromReferrer, pageNameFromTitle, resolveBackTarget, withoutOwnView } from '../backTarget';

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

describe('resolveBackTarget', () => {
  afterEach(() => vi.unstubAllGlobals());

  const visit = (referrer: string, stored: Record<string, string> = {}) => {
    const kept = new Map(Object.entries(stored));
    vi.stubGlobal('window', { location: { origin, pathname: current } });
    vi.stubGlobal('document', { referrer });
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });
    return { target: resolveBackTarget('/dashboard'), kept };
  };
  const view = '/campaigns/y73hj5bsbn/characters/tq4n1g4fnj';

  it('never leads back to the view that sent the owner here', () => {
    const { target, kept } = visit(`${origin}${view}`, { 'realm-page-name:/campaigns/y73hj5bsbn': 'Moonfall' });
    expect(target).toEqual({ href: '/campaigns/y73hj5bsbn', name: 'Moonfall' });
    expect(kept.get(`realm-back:${current}`)).toBe('/campaigns/y73hj5bsbn');
  });

  it.each(['/dashboard', '/campaigns/y73hj5bsbn', '/campaigns/y73hj5bsbn/fight'])('leads from %s to the sheet and back there, also after its editor', (from) => {
    const { target, kept } = visit(`${origin}${from}`);
    expect(target.href).toBe(from);
    for (const next of [`${origin}${current}/edit`, '']) expect(visit(next, Object.fromEntries(kept)).target.href).toBe(from);
  });

  it('mends a target stored before', () => {
    expect(visit('', { [`realm-back:${current}`]: view }).target.href).toBe('/campaigns/y73hj5bsbn');
    expect(visit('', { [`realm-back:${current}`]: '/campaigns/y73hj5bsbn/players' }).target.href).toBe('/campaigns/y73hj5bsbn/players');
  });
});
