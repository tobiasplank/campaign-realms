/** Devices and changes of an account in words */
import { expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { ACCOUNT_EVENTS } from '../accountEvents';
import { ASSISTANT } from '../devices';
import { countryWords, deviceWords } from '../deviceWords';
import { historyEntries } from '../historyWords';

const t = en.settings.devices;

it('names a device by what is known of it', () => {
  expect(deviceWords({ browser: 'Firefox', system: 'Linux' }, t)).toBe('Firefox on Linux');
  expect(deviceWords({ browser: null, system: 'Android' }, t)).toBe('Android');
  expect(deviceWords({ browser: ASSISTANT, system: null }, t)).toBe(t.assistant);
  expect(deviceWords({ browser: null, system: null }, t)).toBe(t.unknown);
});

it('names a country in the reader language and leaves out what is none', () => {
  expect(countryWords('AT', 'de')).toBe('Österreich');
  expect(countryWords(null, 'de')).toBeNull();
  expect(countryWords('?', 'de')).toBeNull();
});

it('says where a change came from, also without a country', () => {
  const event = { kind: 'passwordChanged', at: '2026-12-30T10:00:00Z', browser: 'Firefox', system: 'Linux' } as const;
  expect(historyEntries([{ ...event, country: 'DE' }, { ...event, country: null }], t, 'en').map(({ where }) => where)).toEqual(['Firefox on Linux, Germany', 'Firefox on Linux']);
});

it('has a text for every change', () => {
  expect(Object.keys(en.settings.history.events).sort()).toEqual([...ACCOUNT_EVENTS].sort());
});
