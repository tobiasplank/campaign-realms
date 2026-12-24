import { describe, expect, it } from 'vitest';
import { isStaticPath } from '../staticPaths';

describe('isStaticPath', () => {
  it('knows the files we serve', () => {
    for (const path of ['/favicon.ico', '/_astro/page.B1x.js', '/_image', '/art/species-elf.avif', '/maps/parchment.webp', '/releases/20261223-x/shot-de.webp']) {
      expect(isStaticPath(path), path).toBe(true);
    }
  });

  it('never takes a page for a file because of a dot', () => {
    for (const path of ['/dashboard', '/campaigns/abc.png', '/characters/x.y/sheet', '/campaigns/a/world/v1.2', '/api/assets/covers/a.webp', '/art/', '/admin.', '/versions']) {
      expect(isStaticPath(path), path).toBe(false);
    }
  });
});
