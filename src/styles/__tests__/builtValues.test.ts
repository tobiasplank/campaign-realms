/**
 * Values the build turns into something else than what stands in the file
 * (redesign, plan 20261230_plan_redesign_foundation.md): `border-image: none`
 * comes out empty, and the browser keeps the edge it was meant to take away.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../..');

it('takes painted edges away with border-image-source', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(css|astro)$/.test(file));
  const found = files.filter((file) => /border-image\s*:\s*none/.test(readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')));
  expect(found).toEqual([]);
});
