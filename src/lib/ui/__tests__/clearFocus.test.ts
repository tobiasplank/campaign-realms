import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { bringClear } from '../clearFocus';

const part = (height: number) => {
  const scrollIntoView = vi.fn();
  return { element: { getBoundingClientRect: () => ({ height }), scrollIntoView } as unknown as Element, scrollIntoView };
};

describe('bringClear', () => {
  it('scrolls a control as little as needed', () => {
    const { element, scrollIntoView } = part(44);
    bringClear(element, 800);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  });

  it('leaves what fills most of the window, and nothing at all', () => {
    const { element, scrollIntoView } = part(500);
    bringClear(element, 800);
    bringClear(null, 800);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('heights of the window', () => {
  // On phones 100vh counts the room of the browser's own bar, so the page's end lies behind it
  it('come from dvh, never from vh', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'src'], { encoding: 'utf8' })
      .split('\0')
      .filter((file) => /\.(css|astro|tsx)$/.test(file));
    const found = files.filter((file) => /(height|min-h|max-h|\bh)[^;"'\n]*?(\b\d+vh\b|-screen\b)/.test(readFileSync(file, 'utf8')));
    expect(found).toEqual([]);
  });

  it('never let the frame of a campaign reach further than the window', () => {
    const css = readFileSync('src/styles/campaign-head.css', 'utf8');
    expect(css).toMatch(/html:has\(> \.realm-workspace\) \{\s*height: 100%;/);
    expect(css).toMatch(/\.realm-workspace \{\s*min-height: 0;\s*max-height: 100%;/);
  });
});

describe('bars that stick to an edge of the page', () => {
  const read = (name: string) => readFileSync(`src/styles/${name}.css`, 'utf8');
  /** The bars a rule gives room to, and those whose own controls are taken out of it again */
  const named = (css: string, rule: RegExp) => new Set([...css.matchAll(rule)].flatMap(([, list]) => list.match(/\.realm-[\w-]+/g) ?? []));

  it('never make the page jump when one of their controls gets the focus', () => {
    const files = ['campaign-head', 'global', 'documents', 'bottom-search', 'admin'].map(read).join('\n');
    const room = named(files, /:has\(((?:[^{}])+)\) \{\s*--realm-(?:bar-room|bar-room-top|clear-top|clear-bottom): /g);
    room.delete('.realm-navbar');
    const free = named(files, /([^{}]+) :is\([^{}]*\) \{\s*scroll-margin-block: /g);
    expect(room.size).toBeGreaterThan(8);
    expect([...room].filter((bar) => !free.has(bar))).toEqual([]);
  });
});
