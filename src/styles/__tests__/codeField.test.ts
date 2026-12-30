/**
 * The places of a code field are drawn over the real input (CodeField): they
 * must let every tap through to it, or a tap on a place sets no cursor and
 * opens no keyboard.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const CSS = readFileSync(join(import.meta.dirname, '../code-field.css'), 'utf8');

it('lets a tap on a place through to the input', () => {
  expect(/^\.realm-code__places \{([^}]*)\}/m.exec(CSS)?.[1]).toContain('pointer-events: none;');
  expect(CSS.match(/pointer-events:/g)).toHaveLength(1);
});
