import { describe, expect, it } from 'vitest';
import { leadsAway } from '../leadsAway';

const HERE = 'https://example.test/campaigns/abc/quests?quest=1';
const link = (href: string, more: { target?: string; download?: string } = {}) => ({ href, target: '', download: '', ...more });

describe('leadsAway', () => {
  it('asks for other pages and for the same page loaded anew', () => {
    expect(leadsAway(link('https://example.test/campaigns/abc/journal'), HERE)).toBe(true);
    expect(leadsAway(link('https://example.test/campaigns/abc/quests'), HERE)).toBe(true);
    expect(leadsAway(link(HERE), HERE)).toBe(true);
    expect(leadsAway(link('https://example.test/campaigns/abc/journal#entry', { target: '_self' }), HERE)).toBe(true);
  });

  it('lets places on the page, new tabs, files and other programs through', () => {
    expect(leadsAway(link(`${HERE}#text`), HERE)).toBe(false);
    expect(leadsAway(link('https://example.test/imprint', { target: '_blank' }), HERE)).toBe(false);
    expect(leadsAway(link('blob:https://example.test/1', { download: 'text.txt' }), HERE)).toBe(false);
    expect(leadsAway(link('mailto:someone@example.test'), HERE)).toBe(false);
    expect(leadsAway(link(''), HERE)).toBe(false);
  });
});
