/**
 * Ways through the assistant's guide (src/pages/assistant.astro, plan
 * 20261215_plan_claude_mcp_server.md, D4): which steps a client on a system
 * needs to set the assistant up and to update it, with the commands.
 */
export const GUIDE_CLIENTS = ['desktop', 'code', 'other'] as const;
export type GuideClient = (typeof GUIDE_CLIENTS)[number];

export const GUIDE_SYSTEMS = ['linux', 'mac', 'windows'] as const;
export type GuideSystem = (typeof GUIDE_SYSTEMS)[number];

export type GuideStepId =
  | 'extension' | 'openExtension' | 'node' | 'fetch' | 'save' | 'add' | 'addPath' | 'config' | 'connect'
  | 'newExtension' | 'newFetch' | 'newSave' | 'restartDesktop' | 'restartCode' | 'restartOther' | 'reconnect';

export interface GuideStepPlan {
  id: GuideStepId;
  command?: string;
  /** File below /assistant/ */
  download?: string;
}

export interface GuideWay {
  client: GuideClient;
  /** Null: the same on every system */
  system: GuideSystem | null;
  setup: GuideStepPlan[];
  update: GuideStepPlan[];
}

/** The address the program connects to without REALM_URL (mcp/src/main.ts) */
export const DEFAULT_SERVER = 'https://campaign-realms.eu';
const BUNDLE = 'campaign-realms-assistant.mcpb';
const PROGRAM = 'campaign-realms-assistant.mjs';
/** Linux and macOS: the program in the user's data folder */
const FOLDER = '~/.local/share/campaign-realms';

export const REMOVE_COMMAND = 'claude mcp remove campaign-realms --scope user';
export const VERIFY_COMMANDS = `sha256sum ${PROGRAM}\nshasum -a 256 ${BUNDLE}`;

/** The system the guide opens with, from the browser's own words */
export function systemOf(userAgent: string | null): GuideSystem {
  const agent = userAgent ?? '';
  if (/\bWindows\b/.test(agent)) return 'windows';
  return /\b(?:Macintosh|iPhone|iPad)\b/.test(agent) ? 'mac' : 'linux';
}

/** Commands name REALM_URL only when this server is not the program's own default */
export function guideWays(origin: string, paths: { unix: string; windows: string }): GuideWay[] {
  const other = origin !== DEFAULT_SERVER;
  const add = (path: string) => `claude mcp add campaign-realms --scope user${other ? ` -e REALM_URL=${origin}` : ''} -- node ${path}`;
  const fetchCommand = (check: string) =>
    [`mkdir -p ${FOLDER} && cd ${FOLDER}`, `curl -fLO ${origin}/assistant/${PROGRAM}`, `curl -fsL ${origin}/assistant/SHA256SUMS | grep 'assistant.mjs$' | ${check} -c -`].join('\n');
  const unix = (system: GuideSystem, node: string, check: string): GuideWay => ({
    client: 'code',
    system,
    setup: [{ id: 'node', command: node }, { id: 'fetch', command: fetchCommand(check) }, { id: 'add', command: add(`${FOLDER}/${PROGRAM}`) }, { id: 'connect' }],
    update: [{ id: 'newFetch', command: fetchCommand(check) }, { id: 'restartCode' }, { id: 'reconnect' }],
  });
  const config = JSON.stringify({ mcpServers: { 'campaign-realms': { command: 'node', args: [paths.unix], ...(other ? { env: { REALM_URL: origin } } : {}) } } }, null, 2);
  return [
    {
      client: 'desktop',
      system: null,
      setup: [{ id: 'extension', download: BUNDLE }, { id: 'openExtension' }, { id: 'connect' }],
      update: [{ id: 'newExtension', download: BUNDLE }, { id: 'restartDesktop' }, { id: 'reconnect' }],
    },
    unix('linux', 'sudo dnf install nodejs   # Fedora\nsudo apt install nodejs   # Debian, Ubuntu\nnode --version', 'sha256sum'),
    unix('mac', 'brew install node\nnode --version', 'shasum -a 256'),
    {
      client: 'code',
      system: 'windows',
      setup: [{ id: 'node', command: 'node --version' }, { id: 'save', download: PROGRAM }, { id: 'addPath', command: add(paths.windows) }, { id: 'connect' }],
      update: [{ id: 'newSave', download: PROGRAM }, { id: 'restartCode' }, { id: 'reconnect' }],
    },
    {
      client: 'other',
      system: null,
      setup: [{ id: 'node', command: 'node --version' }, { id: 'save', download: PROGRAM }, { id: 'config', command: config }, { id: 'connect' }],
      update: [{ id: 'newSave', download: PROGRAM }, { id: 'restartOther' }, { id: 'reconnect' }],
    },
  ];
}
