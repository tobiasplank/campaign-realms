/**
 * The member's session in the local MCP server (plan
 * 20261215_plan_claude_mcp_server.md, M1): signs in through the same routes
 * as the login page (password, then the second factor), unlocks the vault
 * with the domain code of the browser and opens campaigns only while the
 * assistant may serve them (`assistantStatus(...).ready`). Cookies, keys and
 * the identity live in this process's memory only and are gone on exit; a
 * remembered device keeps a secret on disk (deviceSecret.ts).
 */
import { fetchWire } from '../../src/lib/api/client';
import { arr, bool, looseObject, narrowed, obj, oneOf, str, type Parser } from '../../src/lib/api/wire';
import { fetchAssistantStatus, type AssistantStatus } from '../../src/lib/campaign/assistant';
import { ensureCampaignKeys, forgetCampaignKeys, type CampaignKeys } from '../../src/lib/campaign/keys';
import { cryptoMemoryStore } from '../../src/lib/crypto/memoryStore';
import { clearIdentitySession } from '../../src/lib/crypto/identitySession';
import { toCampaignRole } from '../../src/lib/campaign/roles';
import { loadIdentityState, type Identity } from '../../src/lib/crypto/identity';
import { unlockIdentity } from '../../src/lib/crypto/vaultActions';
import { isObject } from '../../src/lib/validate';
import type { CampaignModules, CampaignRole } from '../../src/types/database.types';
import type { DeviceSecret } from './deviceSecret';
import type { Runtime } from './runtime';
import { IDLE_MS } from './limits';
import { UndoLog } from './undo';

export type SessionPhase = 'signed-out' | 'second-factor' | 'locked' | 'ready';

export class SessionError extends Error {
  readonly code: 'credentials' | 'second-factor' | 'vault' | 'no-vault' | 'server' | 'signed-out' | 'locked' | 'not-member' | 'not-ready' | 'idle' | 'ended' | 'wait';

  /** `reason`: what the server named, a key of `auth.errors` or `auth.code` */
  constructor(code: SessionError['code'], readonly reason: string | null = null) {
    super(`Session: ${code}`);
    this.code = code;
  }
}

/** The table of a campaign is for the browser alone */
type AssistantModules = Omit<CampaignModules, 'presentation'>;

export interface CampaignSummary {
  id: string;
  publicId: string;
  title: string;
  role: CampaignRole;
  modules: AssistantModules;
  assistant: boolean;
}

export interface OpenCampaign {
  summary: CampaignSummary;
  keys: CampaignKeys;
  identity: Identity;
  status: AssistantStatus;
}

/** `device`: the secret of a device the member had remembered */
const codeWire = looseObject({}, { device: str });
const loginWire = looseObject({}, { mfaRequired: bool, codeFrom: oneOf(['mail', 'app'] as const), user: looseObject({ id: str }), error: str });
// Loose, so a module added later never locks an installed assistant out
const modulesWire: Parser<AssistantModules> = (value, path) =>
  looseObject({ battlemaps: bool, audio: bool, codex: bool, handouts: bool, encounters: bool, journal: bool, planning: bool, quests: bool, shops: bool })(value, path);
const campaignsWire = looseObject({
  campaigns: arr(obj({ id: str, publicId: str, title: str, role: narrowed(toCampaignRole), modules: modulesWire, assistant: bool })),
});

const toError = (code: SessionError['code']) => () => new SessionError(code);
/** 429: after too many wrong ones nobody looks at what was typed this time */
const refused = (code: SessionError['code']) => (status: number, _message: string | undefined, body: unknown) => {
  const { code: named, error } = isObject(body) ? body : {};
  return new SessionError(status === 429 ? 'wait' : code, typeof named === 'string' ? named : typeof error === 'string' ? error : null);
};
/** The sign-in is over: no other code helps */
const OVER: ReadonlySet<string | null> = new Set(['spent', 'gone']);

export class Session {
  phase: SessionPhase = 'signed-out';
  /** Where the code of the second step comes from */
  codeFrom: 'mail' | 'app' = 'app';
  private userId: string | null = null;
  private identity: Identity | null = null;
  private readonly opened = new Map<string, OpenCampaign>();
  private lastUse = 0;

  /** What the assistant changed on characters since signing in, for `character_undo` */
  readonly undo = new UndoLog();

  /** True after the server ended the session (password change, sign-out elsewhere, ban) */
  ended = false;

  constructor(
    private readonly runtime: Runtime,
    private readonly device: DeviceSecret | null = null,
    private readonly now: () => number = Date.now,
  ) {
    // An unlocked session the server no longer accepts forgets its keys at once
    runtime.onUnauthorized = () => {
      if (this.phase !== 'ready') return;
      this.signOut();
      this.ended = true;
    };
  }

  /** Signs out after IDLE_MS without use, so the keys leave memory; true when it did */
  expireIdle(): boolean {
    if (this.phase === 'signed-out' || this.now() - this.lastUse <= IDLE_MS) return false;
    this.signOut();
    return true;
  }

  async signIn(identifier: string, password: string): Promise<SessionPhase> {
    this.signOut();
    this.ended = false;
    const device = (await this.device?.read()) ?? '';
    const body = await fetchWire('/api/auth/login', { method: 'POST', body: JSON.stringify({ identifier, password, client: 'assistant', device }) }, loginWire, refused('credentials'));
    if (!body.user) throw new SessionError('credentials');
    this.userId = body.user.id;
    this.lastUse = this.now();
    this.phase = body.mfaRequired ? 'second-factor' : 'locked';
    this.codeFrom = body.codeFrom ?? 'app';
    return this.phase;
  }

  async secondFactor(code: string, remember = false): Promise<SessionPhase> {
    if (this.phase !== 'second-factor') throw new SessionError('signed-out');
    const trimmed = code.trim();
    const type = /^\d{6}$/.test(trimmed) ? 'totp' : 'recovery';
    const { device } = await fetchWire(
      '/api/auth/mfa/challenge',
      { method: 'POST', body: JSON.stringify({ code: trimmed, type, client: 'assistant', ...(remember ? { remember: 'yes' } : {}) }) },
      codeWire,
      refused('second-factor'),
    ).catch((err: unknown) => {
      if (err instanceof SessionError && OVER.has(err.reason)) this.signOut();
      throw err;
    });
    // The code was asked for, so an older secret counts no more. A full disk never undoes the sign-in
    await this.device?.write(device ?? null).catch((err: unknown) => console.error('[session] Remembering the device failed:', err instanceof Error && 'code' in err ? err.code : 'unknown'));
    this.phase = 'locked';
    return this.phase;
  }

  async unlock(vaultPassword: string): Promise<SessionPhase> {
    if (this.phase !== 'locked' || !this.userId) throw new SessionError('signed-out');
    const state = await loadIdentityState(this.userId);
    if (state.state === 'missing') throw new SessionError('no-vault');
    if (state.state === 'unlocked') {
      this.identity = state.identity;
    } else {
      try {
        this.identity = await unlockIdentity(this.userId, vaultPassword, state);
      } catch {
        throw new SessionError('vault');
      }
    }
    this.phase = 'ready';
    this.lastUse = this.now();
    return this.phase;
  }

  signOut(): void {
    this.runtime.jar.clear();
    // The shared domain code keeps opened keys in module memory; a browser
    // drops them with the page, this process must drop them itself
    forgetCampaignKeys();
    cryptoMemoryStore.lock();
    void clearIdentitySession(false);
    this.userId = null;
    this.identity = null;
    this.opened.clear();
    this.undo.clear();
    this.phase = 'signed-out';
  }

  private ready(): Identity {
    if (this.expireIdle()) throw new SessionError('idle');
    if (this.ended) throw new SessionError('ended');
    this.lastUse = this.now();
    if (this.phase === 'signed-out' || this.phase === 'second-factor') throw new SessionError('signed-out');
    if (!this.identity) throw new SessionError('locked');
    return this.identity;
  }

  /**
   * The member's own keys for their own data outside any campaign (their
   * characters); campaign data goes only through `open`.
   */
  own(): Identity {
    return this.ready();
  }

  async campaigns(): Promise<CampaignSummary[]> {
    this.ready();
    return (await fetchWire('/api/campaigns/mine', undefined, campaignsWire, toError('server'), { requireSuccess: true })).campaigns;
  }

  /**
   * Opens a campaign by its public id, only while the assistant may serve
   * it; asks the server every time, so a withdrawal counts at once.
   */
  async open(publicId: string): Promise<OpenCampaign> {
    const identity = this.ready();
    const campaigns = await this.campaigns();
    const summary = campaigns.find((campaign) => campaign.publicId === publicId.toLowerCase());
    // Keys of campaigns the member left are dropped at once
    for (const id of this.opened.keys()) if (!campaigns.some((campaign) => campaign.id === id)) this.opened.delete(id);
    if (!summary) throw new SessionError('not-member');
    const status = await fetchAssistantStatus(summary.id);
    if (!status.ready) {
      this.opened.delete(summary.id);
      throw new SessionError('not-ready');
    }
    const cached = this.opened.get(summary.id);
    if (cached) return { ...cached, summary, status };
    const keys = await ensureCampaignKeys(summary.id, identity);
    const open = { summary, keys, identity, status };
    this.opened.set(summary.id, open);
    return open;
  }
}
