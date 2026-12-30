// Known devices and the mail about a new one (plan documentation/20261221_plan_next_stage/03_roles.md)
import { describe, expect, it } from 'vitest';
import { describeDevice, deviceNames, isStrangeDevice } from '../devices';

const from = (agent: string, country = '') => new Headers({ 'user-agent': agent, 'cf-ipcountry': country });

describe('describeDevice', () => {
  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0', 'Edge, Windows'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox, Linux'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Safari, iPhone'],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', 'Chrome, Android'],
  ])('names browser and system', (agent, name) => {
    expect(describeDevice(from(agent))).toBe(name);
  });

  it("never repeats the header's own words", () => {
    expect(describeDevice(from('<b>Open https://evil.example</b>'))).toBeNull();
    expect(describeDevice(new Headers())).toBeNull();
  });
});

describe('deviceNames', () => {
  it('knows the assistant and the system it runs on', () => {
    expect(deviceNames(from('CampaignRealmsAssistant (Macintosh)'))).toEqual({ browser: 'Assistant', system: 'macOS', country: null });
  });

  it('takes a country only as two letters, and none for unknown ones', () => {
    expect(['DE', 'XX', 'T1', 'de', '', 'DEU', '<b>'].map((country) => deviceNames(from('', country)).country)).toEqual(['DE', null, null, null, null, null, null]);
  });
});

describe('isStrangeDevice', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  it('warns about a new device, and about the first one unless the account is new', () => {
    expect(isStrangeDevice('new', '2026-12-22T11:50:00Z', now)).toBe(true);
    expect(isStrangeDevice('known', '2026-01-01T00:00:00Z', now)).toBe(false);
    expect(isStrangeDevice('first', '2026-12-22T11:50:00Z', now)).toBe(false);
    expect(isStrangeDevice('first', '2026-01-01T00:00:00Z', now)).toBe(true);
    expect(isStrangeDevice(null, '2026-01-01T00:00:00Z', now)).toBe(false);
  });
});
