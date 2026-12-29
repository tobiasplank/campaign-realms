/**
 * Shared ground of the tools (plan 20261215_plan_claude_mcp_server.md, M1):
 * the session, the sign-in link, and texts for the model when a step is
 * missing. Messages name codes and next steps only, never content.
 */
import type { ConnectLink } from '../connectPage';
import type { WriteBudget } from '../limits';
import { SessionError, type OpenCampaign, type Session } from '../session';
import { isCampaignDm } from '../../../src/lib/rbac';

export interface ToolContext {
  session: Session;
  /** Origin of the campaign server, for links the user opens */
  origin: string;
  /** Writes left this hour; tools that write more than once take it themselves */
  budget: WriteBudget;
  connect(): Promise<ConnectLink>;
}

const MESSAGES: Record<SessionError['code'], string> = {
  'signed-out': 'Not signed in. Call the "connect" tool and show the user the link.',
  locked: 'The vault is locked. Call the "connect" tool and show the user the link.',
  wait: 'There were too many wrong passwords or codes. The sign-in page says how long to wait: 15 minutes, or up to an hour when the whole account waits.',
  credentials: 'Signing in failed.',
  'second-factor': 'The code was not accepted.',
  vault: 'The vault password was not accepted.',
  'no-vault': 'This account has no key vault yet; the user must set it up once in the web app.',
  server: 'The campaign server did not answer as expected. Try again later.',
  'not-member': 'No campaign with this id among the user\'s campaigns. Use list_campaigns.',
  ended: 'The campaign server ended the session (for example after a password change or a sign-out on another device), so the keys left memory. Call the "connect" tool and show the user the link.',
  idle: 'The session was signed out after an hour without use, so the keys left memory. Call the "connect" tool and show the user the link.',
  'not-ready': 'The assistant is not active in this campaign: it is switched off or not every member agreed yet. The owner switches it on in the campaign settings; every member agrees on the campaign dashboard.',
};

export function explain(err: unknown): string {
  if (err instanceof SessionError) return MESSAGES[err.code];
  return err instanceof Error && err.message ? err.message : 'The tool failed.';
}

/** Throws a readable error unless the member holds a DM role in the campaign */
export function requireDm(open: OpenCampaign): void {
  if (!isCampaignDm(open.summary.role)) throw new Error('Only DMs may do this in this campaign.');
}

export function requireModule(open: OpenCampaign, module: keyof OpenCampaign['summary']['modules']): void {
  if (!open.summary.modules[module]) throw new Error(`The module "${module}" is switched off in this campaign.`);
}
