/** Every card of the stream board stands for itself */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../../../i18n/en';
import { NOT_LOADED } from '../../../../lib/campaign/streamState';
import type { CampaignStreams as Streams } from '../../cockpit/useCampaignStreams';
import CampaignStreams from '../CampaignStreams';

const loaded = vi.hoisted(() => ({ streams: null as unknown }));
vi.mock('../../cockpit/useCampaignStreams', () => ({ useCampaignStreams: () => loaded.streams }));

const FAILED = { list: null, failed: true };
const base: Streams = { identity: null, locked: false, chat: NOT_LOADED, rolls: NOT_LOADED, rollMessages: null, encounter: NOT_LOADED, encounterCombatants: new Map(), reload: () => undefined };
const render = (streams: Partial<Streams>) => {
  loaded.streams = { ...base, ...streams };
  return renderToStaticMarkup(<CampaignStreams lang="en" userId="u" campaignId="c" encounters />);
};
const c = en.cockpitChat;

describe('the stream board', () => {
  beforeEach(() => {
    loaded.streams = base;
  });

  const quiet = { list: [], failed: false };
  const message = (id: string, createdAt: string, text: string) => ({ id, senderId: 'x', senderName: '', createdAt, text });

  it('says what failed and still that the rest is quiet', () => {
    const html = render({ chat: FAILED, rolls: quiet, encounter: quiet });
    expect(html).toContain(c.loadFailed);
    expect(html).toContain(en.campaignStreams.empty);
  });

  it('shows the three newest lines, the newest first', () => {
    const list = [message('a', '2026-12-28T00:00:01Z', 'oldest'), message('b', '2026-12-28T00:00:04Z', 'four'), message('c', '2026-12-28T00:00:02Z', 'two'), message('d', '2026-12-28T00:00:03Z', 'three')];
    const html = render({ chat: { list, failed: false }, rolls: quiet, encounter: quiet });
    const places = ['four', 'three', 'two'].map((text) => html.indexOf(text));
    expect(places.every((place) => place >= 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(html).not.toContain('oldest');
  });

  it('keeps the messages when loading them again failed', () => {
    const entry = message('m', '2026-12-28T00:00:00Z', 'Hold the gate');
    const html = render({ chat: { list: [entry], failed: true } });
    expect(html).toContain('Hold the gate');
    expect(html).toContain(c.someone);
    expect(html).not.toContain(c.loadFailed);
  });

  it('never calls a fight that did not load quiet', () => {
    const html = render({ chat: FAILED, rolls: FAILED, encounter: FAILED });
    expect(html).toContain(c.encounterFailed);
    expect(html).not.toContain(en.campaignStreams.empty);
  });
});
