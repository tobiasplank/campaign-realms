import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (ink: string, ground: string) => (light(ground) + 0.05) / (light(ink) + 0.05);

describe('a menu that opens upon paper', () => {
  it.each(['paper.css', 'parchment.css'])('reads in the ink of %s, whatever the theme', (file) => {
    const css = readFileSync(`src/styles/${file}`, 'utf8');
    const value = (name: string) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1] ?? '';
    const ground = value('realm-bg-raised');
    for (const ink of ['realm-ink', 'realm-ink-soft', 'realm-danger', 'realm-lamp']) expect(contrast(value(ink), ground), ink).toBeGreaterThanOrEqual(4.5);
  });
});
