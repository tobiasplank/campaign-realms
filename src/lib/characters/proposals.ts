/**
 * Browser side of character proposals (plan section 7.11, phase 10c):
 * loading, opening, writing and answering. See characterProposals.ts for the
 * encryption and srd521/proposals.ts for the content.
 */
import { generateRawAesKey } from '../crypto/aes';
import {
  openProposalPart,
  sealProposalPart,
  unwrapProposalKey,
  wrapProposalKey,
  type ProposalContext,
} from '../crypto/characterProposals';
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { parseDmProposal, parsePlayerAnswers, type DmProposal, type PlayerAnswers } from '../rules/srd521/proposals';
import { proposalResponseWire, type ProposalAnswerWrite, type ProposalResponse, type ProposalStatus, type ProposalWrite } from './proposalWire';
import { fetchWire, type ErrorFactory } from '../api/client';
import { int, looseObject, raw, type Parser } from '../api/wire';

export class ProposalError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const url = (campaignId: string, characterId?: string) =>
  `/api/campaigns/${campaignId}/proposals${characterId ? `?character=${characterId}` : ''}`;

const proposalError: ErrorFactory = (status, message) => new ProposalError(status, message ?? '');

function request(target: string, init?: RequestInit): Promise<unknown>;
function request<T>(target: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T>;
function request(target: string, init: RequestInit = {}, parser: Parser<unknown> = raw): Promise<unknown> {
  return fetchWire(target, init, parser, proposalError);
}

export function fetchProposal(campaignId: string, characterId: string): Promise<ProposalResponse> {
  return request(url(campaignId, characterId), undefined, proposalResponseWire);
}

/** An opened proposal; `answers` only when they refer to the current revision */
export interface OpenProposal {
  status: ProposalStatus;
  revision: number;
  proposal: DmProposal;
  answers: PlayerAnswers | null;
  /** Answers to an older revision (the DM changed the proposal since) */
  staleAnswers: PlayerAnswers | null;
  key: Uint8Array;
}

async function openParts(response: ProposalResponse, ctx: ProposalContext, key: Uint8Array): Promise<OpenProposal> {
  const stored = response.proposal;
  if (!stored || !response.author) throw new ProposalError(422, 'damaged');
  const proposal = parseDmProposal(await openProposalPart(key, ctx, 'dm', stored.revision, stored.dm, response.author));
  if (!proposal) throw new ProposalError(422, 'damaged');
  let answers: PlayerAnswers | null = null;
  if (stored.player && response.owner.signingKeys) {
    try {
      answers = parsePlayerAnswers(await openProposalPart(key, ctx, 'player', stored.playerRevision, stored.player, response.owner.signingKeys));
    } catch {
      answers = null;
    }
  }
  const current = stored.playerRevision === stored.revision;
  return { status: stored.status, revision: stored.revision, proposal, answers: current ? answers : null, staleAnswers: current ? null : answers, key };
}

/** DM roles: opens with the DM keypair of the version it was wrapped for */
export async function openProposalAsDm(response: ProposalResponse, ctx: ProposalContext, keys: CampaignKeys): Promise<OpenProposal | null> {
  const stored = response.proposal;
  if (!stored) return null;
  if (!keys.dmKeypair || keys.keys.dm?.version !== stored.dmKeyVersion) throw new ProposalError(409, 'dm-key-version');
  const key = await unwrapProposalKey(stored.dmWrappedKey, ctx, 'dm', stored.dmKeyVersion, keys.dmKeypair.privateKeys);
  return openParts(response, ctx, key);
}

/** The owner: opens a sent proposal of their own character */
export async function openProposalAsOwner(response: ProposalResponse, ctx: ProposalContext, identity: Identity): Promise<OpenProposal | null> {
  const stored = response.proposal;
  if (!stored) return null;
  const key = await unwrapProposalKey(stored.ownerWrappedKey, ctx, 'owner', stored.dmKeyVersion, identity.privateKeys);
  return openParts(response, ctx, key);
}

/**
 * DM roles: stores the DM part as a draft or sends it. The key stays while
 * the DM key version is the same, so earlier answers stay readable.
 */
export async function saveProposal(
  response: ProposalResponse,
  ctx: ProposalContext,
  keys: CampaignKeys,
  identity: Identity,
  proposal: DmProposal,
  status: 'draft' | 'sent',
  existingKey: Uint8Array | null,
): Promise<{ key: Uint8Array; revision: number }> {
  const dm = keys.keys.dm;
  if (!dm || !keys.dmKeypair) throw new ProposalError(409, 'dm-key-missing');
  if (!response.owner.publicKeys) throw new ProposalError(409, 'owner-keys-missing');
  const stored = response.proposal;
  const keepKey = existingKey && stored && stored.dmKeyVersion === dm.version;
  const key = keepKey ? existingKey : generateRawAesKey();
  const wraps = keepKey
    ? { dmWrappedKey: stored.dmWrappedKey, ownerWrappedKey: stored.ownerWrappedKey }
    : await wrapProposalKey(key, ctx, dm.version, keys.dmKeypair.publicKeys, response.owner.publicKeys);
  const current = stored?.revision ?? 0;
  const body: ProposalWrite = {
    characterId: ctx.characterId,
    status,
    revision: current,
    dmKeyVersion: dm.version,
    ...wraps,
    dm: await sealProposalPart(key, ctx, 'dm', current + 1, proposal, identity.signingKeys),
  };
  const result = await request(url(ctx.campaignId), { method: 'PUT', body: JSON.stringify(body) }, looseObject({ revision: int }));
  return { key, revision: result.revision };
}

/** The owner answers the current revision */
export async function answerProposal(ctx: ProposalContext, opened: OpenProposal, answers: PlayerAnswers, identity: Identity): Promise<void> {
  const body: ProposalAnswerWrite = {
    characterId: ctx.characterId,
    revision: opened.revision,
    player: await sealProposalPart(opened.key, ctx, 'player', opened.revision, answers, identity.signingKeys),
  };
  await request(url(ctx.campaignId), { method: 'POST', body: JSON.stringify(body) });
}

/** DM roles take a proposal back or remove an answered one; with `revision` only while that revision still waits for its answer */
export async function closeProposal(ctx: ProposalContext, revision?: number): Promise<void> {
  await request(`${url(ctx.campaignId, ctx.characterId)}${revision === undefined ? '' : `&revision=${revision}`}`, { method: 'DELETE' });
}

/** DM roles have the answers to this revision before them; they stay readable but wait for nobody any more */
export async function markAnswersSeen(ctx: ProposalContext, revision: number): Promise<void> {
  await request(url(ctx.campaignId), { method: 'PATCH', body: JSON.stringify({ characterId: ctx.characterId, revision }) });
}

/** Whether answers say more than yes to every point */
export function answersSaySomething({ proposal, answers }: Pick<OpenProposal, 'proposal' | 'answers'>): boolean {
  const given = new Map((answers?.answers ?? []).map((answer) => [answer.id, answer]));
  return proposal.items.some((item) => {
    const answer = given.get(item.id);
    return !answer?.accepted || answer.comment.trim() !== '';
  });
}

/**
 * Which of these characters have answers a DM role should read: a point
 * declined or commented on. What can't be opened stays in, so nothing gets
 * lost unseen.
 */
export async function answersToRead(campaignId: string, characterIds: readonly string[], keys: CampaignKeys): Promise<Set<string>> {
  const left = await Promise.all(
    characterIds.map(async (characterId) => {
      try {
        const opened = await openProposalAsDm(await fetchProposal(campaignId, characterId), { campaignId, characterId }, keys);
        return opened?.status === 'answered' && answersSaySomething(opened) ? [characterId] : [];
      } catch (err) {
        console.warn('[proposals] Looking into the answers failed:', err);
        return [characterId];
      }
    }),
  );
  return new Set(left.flat());
}
