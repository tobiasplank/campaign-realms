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

  it('shows rolls and the fight when only the chat failed', () => {
    const html = render({ chat: FAILED, rolls: { list: [], failed: false }, encounter: { list: [], failed: false } });
    expect(html).toContain(c.loadFailed);
    expect(html).toContain(c.emptyRolls);
    expect(html).toContain(c.emptyEncounter);
  });

  it('keeps the messages when loading them again failed', () => {
    const entry = { id: 'm', senderId: 'x', senderName: '', createdAt: '2026-12-28T00:00:00Z', text: 'Hold the gate' };
    const html = render({ chat: { list: [entry], failed: true } });
    expect(html).toContain('Hold the gate');
    expect(html).toContain(c.someone);
    expect(html).not.toContain(c.loadFailed);
  });

  it('never calls a fight that did not load quiet', () => {
    const html = render({ encounter: FAILED });
    expect(html).toContain(c.encounterFailed);
    expect(html).not.toContain(c.emptyEncounter);
  });
});
