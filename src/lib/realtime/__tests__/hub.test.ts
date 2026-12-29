import { describe, expect, it, vi } from 'vitest';
import { listenLive, sendLive } from '../hub';

const TOPIC = 'planning:01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const packet = { type: 'hello', from: '5feeb93f-0f87-483b-b26f-67fa5a0112d1' };

describe('live packets', () => {
  it('reach everyone on the topic at once, without a service in between', () => {
    const [first, second, elsewhere] = [vi.fn(), vi.fn(), vi.fn()];
    const stops = [listenLive(TOPIC, first), listenLive(TOPIC, second), listenLive('planning:other', elsewhere)];
    sendLive(TOPIC, packet);
    expect(first).toHaveBeenCalledExactlyOnceWith(packet);
    expect(second).toHaveBeenCalledExactlyOnceWith(packet);
    expect(elsewhere).not.toHaveBeenCalled();
    stops.forEach((stop) => stop());
  });

  it('no longer reach who left, also after somebody new came', () => {
    const [gone, here] = [vi.fn(), vi.fn()];
    const leave = listenLive(TOPIC, gone);
    leave();
    const stop = listenLive(TOPIC, here);
    leave();
    sendLive(TOPIC, packet);
    expect(gone).not.toHaveBeenCalled();
    expect(here).toHaveBeenCalledOnce();
    stop();
    sendLive(TOPIC, packet);
    expect(here).toHaveBeenCalledOnce();
  });

  it('reach the others when one leaves or fails on the way', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const last = vi.fn();
    const leave = listenLive(TOPIC, () => leave());
    const failing = listenLive(TOPIC, () => {
      throw new Error('secret');
    });
    const stop = listenLive(TOPIC, last);
    sendLive(TOPIC, packet);
    expect(last).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith('[realtime] Listener failed:', 'Error');
    failing();
    stop();
    log.mockRestore();
  });
});
