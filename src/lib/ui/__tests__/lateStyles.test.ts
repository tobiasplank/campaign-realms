import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadStyles } from '../lateStyles';

describe('loadStyles', () => {
  const links: { rel: string; href: string; onload: () => void; onerror: () => void; remove: () => void }[] = [];
  beforeEach(() => {
    links.length = 0;
    vi.stubGlobal('document', { createElement: () => ({ remove: vi.fn() }), head: { append: (link: (typeof links)[number]) => links.push(link) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('waits until the styles are there', async () => {
    let there = false;
    const loading = loadStyles('/a.css').then(() => (there = true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(there).toBe(false);
    expect(links).toMatchObject([{ rel: 'stylesheet', href: '/a.css' }]);
    links[0].onload();
    await loading;
    expect(there).toBe(true);
  });

  it('fails when the file is gone', async () => {
    const loading = loadStyles('/a.css');
    links[0].onerror();
    await expect(loading).rejects.toThrow('styles');
    expect(links[0].remove).toHaveBeenCalled();
  });
});
