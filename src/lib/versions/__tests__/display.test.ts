import { describe, expect, it } from 'vitest';
import { translator } from '../../../i18n';
import { versionLabel, versionNumber } from '../display';
import { RefusalCounter } from '../refusals';

describe('versionLabel', () => {
  const t = translator('de');
  it('puts the stage in front and keeps the build mark', () => {
    expect(versionLabel('0.30.1-alpha', t)).toBe('Alpha 0.30.1');
    expect(versionLabel('0.0.1-beta+dev', t)).toBe('Beta 0.0.1+dev');
    expect(versionLabel('1.2.0', t)).toBe('Version 1.2.0');
  });
  it('leaves other text alone', () => {
    expect(versionLabel('unknown', t)).toBe('unknown');
    expect(versionNumber('0.7.0-alpha')).toBe('0.7.0');
  });
});

describe('RefusalCounter', () => {
  it('counts the last 24 hours only', () => {
    const hour = 3_600_000;
    const counter = new RefusalCounter();
    counter.add(0);
    counter.add(hour);
    counter.add(hour + 5);
    expect(counter.count(23 * hour)).toBe(3);
    expect(counter.count(24 * hour)).toBe(2);
    counter.add(30 * hour);
    expect(counter.count(30 * hour)).toBe(1);
  });
});
