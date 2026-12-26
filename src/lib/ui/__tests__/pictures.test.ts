/** Whether the page loads pictures: the member's setting first, then the device's data saver */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeAppearance } from '../../appearance';
import { picturesWanted } from '../pictures';

afterEach(() => vi.unstubAllGlobals());

function on(pictures: string | undefined, saveData?: boolean) {
  vi.stubGlobal('document', { documentElement: { dataset: { pictures } } });
  vi.stubGlobal('navigator', saveData === undefined ? {} : { connection: Object.assign(new EventTarget(), { saveData }) });
  return picturesWanted();
}

describe('picturesWanted', () => {
  it('follows the device by default', () => {
    expect(on('device', true)).toBe(false);
    expect(on('device', false)).toBe(true);
    // Firefox and Safari report nothing
    expect(on('device')).toBe(true);
    expect(on(undefined, true)).toBe(false);
  });

  it('follows the setting whatever the device says', () => {
    expect(on('always', true)).toBe(true);
    expect(on('never', false)).toBe(false);
  });

  it('comes from a setting that knows three values', () => {
    expect(normalizeAppearance({ pictures: 'never' }).pictures).toBe('never');
    expect(normalizeAppearance({ pictures: 'sometimes' }).pictures).toBe('device');
  });
});
