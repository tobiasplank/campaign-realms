/**
 * Entry of the local MCP server for any MCP client the member chooses (plan
 * 20261215_plan_claude_mcp_server.md, M1). Started by that client as
 * `node mcp/dist/realm-mcp.mjs` with REALM_URL pointing at the campaign
 * server. stdout carries the protocol only, so every console output of the
 * domain code goes to stderr.
 */
import { openConnectPage, type ConnectLink } from './connectPage';
import { GUIDE, INSTRUCTIONS } from './guide';
import { serve, type ServerDefinition, type Tool } from './protocol';
import { framed, serverUrl, WriteBudget } from './limits';
import { deviceSecret } from './deviceSecret';
import { installRuntime } from './runtime';
import { Session, SessionError } from './session';
import { coreTools } from './tools/core';
import { characterTools } from './tools/characters';
import { characterUpdateTools } from './tools/characterUpdate';
import { characterUndoTools } from './tools/characterUndo';
import { sheetTools } from './tools/sheets';
import { codexTools } from './tools/codex';
import { importTools } from './tools/importPlan';
import { npcTools } from './tools/npcs';
import { overviewTools } from './tools/overview';
import { journalTools } from './tools/journal';
import { planningTools } from './tools/planning';
import { shopTools } from './tools/shops';
import { homebrewTools } from './tools/homebrew';
import { questTools } from './tools/quests';
import { worldTools } from './tools/world';
import { encounterTools } from './tools/encounter';
import { srdTools } from './tools/srd';
import { streamTools } from './tools/streams';
import { logTools } from './tools/logs';
import { explain, type ToolContext } from './tools/context';

const toStderr = (...parts: unknown[]) => process.stderr.write(`${parts.map(String).join(' ')}\n`);
console.log = toStderr;
console.info = toStderr;
console.warn = toStderr;
console.debug = toStderr;

const base = serverUrl(process.env.REALM_URL ?? 'https://campaign-realms.eu');
const session = new Session(installRuntime(base), deviceSecret(base.origin));

let link: ConnectLink | null = null;
const budget = new WriteBudget();
const context: ToolContext = {
  session,
  origin: base.origin,
  budget,
  async connect() {
    link?.close();
    link = await openConnectPage(session);
    return link;
  },
};

/** Read tools whose answers hold text members wrote */
const CONTENT_READS = /^((world|journal|plan|quest|codex|shop|encounter|character|npc)_(list|read)|encounter_state|chat_read|log_read|campaign_roster|calendar_get)$/;

/** Read results that hold members' text are framed as data; tools that write take from the budget before they run; `writes` returning 0 means the tool takes itself (import) */
/** A call that failed because the server ended the session says so, whatever the domain code reported */
const noticed = (tool: Tool): Tool => ({
  ...tool,
  async call(input) {
    const result = await tool.call(input);
    return result.isError && session.ended ? { text: explain(new SessionError('ended')), isError: true } : result;
  },
});

const guarded = (tool: Tool): Tool =>
  tool.readOnly
    ? CONTENT_READS.test(tool.name)
      ? {
          ...tool,
          async call(input) {
            const result = await tool.call(input);
            return result.isError ? result : { ...result, text: framed(result.text) };
          },
        }
      : tool
    : {
        ...tool,
        async call(input) {
          budget.take(tool.writes ? tool.writes(input) : 1);
          return tool.call(input);
        },
      };

// Keys leave memory after an hour without tool calls, also when no call comes
setInterval(() => session.expireIdle(), 60_000).unref();

const tools = [...coreTools(context), ...worldTools(context), ...journalTools(context), ...planningTools(context), ...questTools(context), ...shopTools(context), ...homebrewTools(context), ...codexTools(context), ...characterTools(context), ...sheetTools(context), ...characterUpdateTools(context), ...characterUndoTools(context), ...npcTools(context), ...importTools(context), ...overviewTools(context), ...encounterTools(context), ...srdTools(context), ...streamTools(context), ...logTools(context)].map(guarded).map(noticed);

const server: ServerDefinition = {
  name: 'campaign-realms',
  // Clients compare this number the usual way, so it only rises (src/lib/versions/compute.ts)
  version: __REALM_ASSISTANT_PACKAGE__,
  instructions: INSTRUCTIONS,
  tools: () => tools,
  resources: () => [
    { uri: 'realm://guide', name: 'Campaign guide', description: 'What each module is for and how to move documents into a campaign.', mimeType: 'text/markdown', read: async () => GUIDE },
  ],
  prompts: () => [
    {
      name: 'import_document',
      title: 'Move a document into a campaign',
      description: 'Splits the user\'s own notes or documents into quests, journal entries, DM planning, codex articles and world register entries.',
      arguments: [
        { name: 'campaign', description: 'Campaign id from list_campaigns', required: true },
        { name: 'document', description: 'Path or name of the document to read', required: true },
      ],
      render: (args) =>
        `Move the document "${args.document}" into the campaign ${args.campaign}. Read realm://guide first, then read the whole document and show me a plan of what goes into which module (with party or gm visibility) and which places, organizations and persons you will create or reuse. Wait for my confirmation before writing anything; then write the confirmed plan with import_apply.`,
    },
  ],
};

serve(server, process.stdin, process.stdout);
