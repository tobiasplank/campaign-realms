/**
 * A small server in memory for content of a campaign, in place of
 * campaignContent/client: it checks versions like the real one and shows
 * players only what is not kept for DM roles.
 */

export interface Row {
  id: string;
  kind: string;
  visibility: string;
  revision: number;
  updatedAt: string;
  payload: Record<string, unknown>;
  /** Why it can't be opened */
  closed?: string;
}

export const server = { rows: [] as unknown[], writes: [] as string[], clock: 0, dm: true, fail: null as null | ((write: string) => unknown), asked: null as null | ((what: string) => void), wrote: null as null | ((row: Row) => unknown) };

export class RequestError extends Error {
  readonly status: number;
  constructor(status: number) {
    super('');
    this.status = status;
  }
}

export const contentClient = (() => {
  const list = () => server.rows as Row[];
  const readable = () => list().filter((row) => server.dm || row.visibility !== 'gm');
  const write = (text: string) => {
    const problem = server.fail?.(text);
    if (problem) throw problem;
    server.writes.push(text);
  };
  const outline = async () => {
    server.asked?.('outline');
    return readable().map(({ id, kind, visibility }) => ({ id, kind, visibility, rekeyRequired: false }));
  };
  const fetchKinds = async (_campaign: string, kinds: string[]) => {
    server.asked?.(kinds.join(','));
    return readable()
      .filter((row) => kinds.includes(row.kind))
      .map((row) => ({ ...row, envelope: { keyVersion: 1, revision: row.revision } }))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  };
  return {
    ContentRequestError: RequestError,
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: fetchKinds,
    requestCampaignContent: fetchKinds,
    openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
      if (row.closed) return { ok: false, reason: row.closed };
      const parsed = kinds[row.kind](row.payload);
      return parsed.ok ? { ok: true, value: { kind: row.kind, payload: parsed.value }, handle: { id: row.id, revision: row.revision, visibility: row.visibility } } : { ok: false, reason: 'damaged' };
    },
    saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; payload: Record<string, unknown>; id?: string; previous?: { id: string; revision: number } }, _keys: unknown, who: { turn?: () => Promise<void> }) => {
      await who.turn?.();
      const id = input.previous?.id ?? input.id!;
      const known = list().find((row) => row.id === id);
      if ((known?.revision ?? 0) !== (input.previous?.revision ?? 0)) throw new RequestError(409);
      write(`${input.kind}`);
      const row: Row = { id, kind: input.kind, visibility: input.visibility, revision: (known?.revision ?? 0) + 1, updatedAt: String(++server.clock).padStart(6, '0'), payload: input.payload };
      server.rows = [...list().filter((other) => other.id !== id), row];
      await server.wrote?.(row);
      return { id, revision: row.revision, visibility: row.visibility };
    },
    deleteCampaignContent: async (_campaign: string, id: string) => {
      if (!list().some((row) => row.id === id)) throw new RequestError(404);
      write('delete');
      server.rows = list().filter((row) => row.id !== id);
    },
  };
})();
