/**
 * Tools for connecting and finding campaigns (plan
 * 20261215_plan_claude_mcp_server.md, M1).
 */
import type { Tool } from '../protocol';
import { CAMPAIGN_PROPERTY, campaignArg, only } from '../input';
import { fetchAssistantStatus } from '../../../src/lib/campaign/assistant';
import { explain, type ToolContext } from './context';

export function coreTools(context: ToolContext): Tool[] {
  const { session } = context;
  return [
    {
      name: 'connect',
      title: 'Connect to CampaignRealms',
      description: 'Shows whether the assistant is signed in and unlocked. If not, returns a link to a local sign-in page; show it to the user, who signs in there (never ask for passwords in the chat), then call this tool again.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, []);
        if (session.phase === 'ready') return { text: 'Connected and unlocked.', structured: { connected: true } };
        const link = await context.connect();
        return { text: `Not connected yet. Ask the user to open this link in their browser on this device and sign in: ${link.url}`, structured: { connected: false, url: link.url } };
      },
    },
    {
      name: 'list_campaigns',
      title: 'List campaigns',
      description: 'Lists the user\'s campaigns with id, title, role, the modules switched on and whether the assistant is switched on there.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, []);
        try {
          const campaigns = await session.campaigns();
          const lines = campaigns.map((campaign) => {
            const modules = Object.entries(campaign.modules).filter(([, on]) => on).map(([id]) => id);
            return `- ${campaign.publicId}: "${campaign.title}" (role ${campaign.role}; modules ${modules.join(', ') || 'none'}; assistant ${campaign.assistant ? 'on' : 'off'})`;
          });
          return { text: lines.length ? lines.join('\n') : 'The user has no campaigns.', structured: { campaigns } };
        } catch (err) {
          return { text: explain(err), isError: true };
        }
      },
    },
    {
      name: 'campaign_status',
      title: 'Campaign status',
      description: 'Says whether the assistant may work in a campaign: switched on, how many members agreed and how many are still missing.',
      inputSchema: { type: 'object', properties: { ...CAMPAIGN_PROPERTY }, required: ['campaign'], additionalProperties: false },
      readOnly: true,
      async call(input) {
        only(input, ['campaign']);
        const publicId = campaignArg(input);
        try {
          const summary = (await session.campaigns()).find((campaign) => campaign.publicId === publicId);
          if (!summary) return { text: 'No campaign with this id. Use list_campaigns.', isError: true };
          const status = await fetchAssistantStatus(summary.id);
          const text = !status.enabled
            ? 'The assistant is switched off in this campaign. The owner or a co-owner can switch it on in the campaign settings.'
            : status.ready
              ? 'The assistant is active: every member agreed.'
              : `The assistant is switched on, but ${status.missing.length} of ${status.members.length} members still have to agree on the campaign dashboard.`;
          return { text, structured: { enabled: status.enabled, ready: status.ready, members: status.members.length, missing: status.missing.length } };
        } catch (err) {
          return { text: explain(err), isError: true };
        }
      },
    },
  ];
}
