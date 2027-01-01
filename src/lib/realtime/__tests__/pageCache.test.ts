/** Streams of a page that was left close, and open again only when the browser had kept it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { onPageKept } from '../pageCache';

const page = new EventTarget();
beforeEach(() => vi.stubGlobal('window', page));
afterEach(() => vi.unstubAllGlobals());

const leave = () => page.dispatchEvent(new Event('pagehide'));
const show = (persisted: boolean) => page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

it('tells when a page is left and when a kept one comes back', () => {
  const [away, back] = [vi.fn(), vi.fn()];
  const stop = onPageKept({ away, back });
  // The first showing of a page
  show(false);
  expect(back).not.toHaveBeenCalled();
  leave();
  show(true);
  expect(away).toHaveBeenCalledOnce();
  expect(back).toHaveBeenCalledOnce();
  stop();
  leave();
  show(true);
  expect(away).toHaveBeenCalledOnce();
  expect(back).toHaveBeenCalledOnce();
});
