/**
 * The notes of DM roles about an NPC and the way there from the story of a
 * character that became one, against a small server in memory that checks
 * versions like the real one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  revision: number;
  createdAt: string;
  payload: { v: 1; npcId: string; text: string; base?: NpcBase };
  /** Why it can't be opened */
  closed?: string;
}

const { server, RequestError } = vi.hoisted(() => ({
  server: { rows: [] as unknown[], secrets: '', revision: 1, checked: false, story: 'ok', steps: [] as string[], breakAt: '', gone: false, notes: {} as Record<string, string>, more: {} as Record<string, object>, kept: 'ok' },
  RequestError: class extends Error {
    constructor(readonly status: number) {
      super('');
    }
  },
}));
const rows = () => server.rows as Row[];
const step = (name: string) => {
  if (server.breakAt === name) throw new RequestError(503);
  server.steps.push(name);
};

vi.mock('../../campaignContent/client', () => ({
  ContentRequestError: RequestError,
  fetchCampaignContent: async () => rows().map((row) => ({ ...row, kind: 'npc_secret', visibility: 'gm', rekeyRequired: false, envelope: { keyVersion: 1, revision: row.revision } })),
  openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
    if (row.closed) return { ok: false, reason: row.closed };
    const parsed = kinds.npc_secret(row.payload);
    return parsed.ok ? { ok: true, value: { kind: 'npc_secret', payload: parsed.value }, handle: { id: row.id, revision: row.revision } } : { ok: false, reason: 'damaged' };
  },
  deleteCampaignContent: async (_campaign: string, id: string) => void (server.rows = rows().filter((row) => row.id !== id)),
  saveCampaignContent: async (_kinds: unknown, input: { visibility: string; payload: Row['payload']; id?: string; previous?: { id: string; revision: number } }) => {
    expect(input.visibility).toBe('gm');
    const id = input.previous?.id ?? input.id!;
    const known = rows().find((row) => row.id === id);
    if ((known?.revision ?? 0) !== (input.previous?.revision ?? 0)) throw new RequestError(409);
    step('note');
    server.rows = [...rows().filter((row) => row.id !== id), { id, revision: (known?.revision ?? 0) + 1, createdAt: known?.createdAt ?? String(rows().length), payload: input.payload }];
  },
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../client', () => {
  const record = () => ({ id: NPC, publicId: 'npc', campaignId: 'c', revision: server.revision });
  return {
    fetchNpcs: async (_campaign: string, options: { uncheckedOnly?: boolean } = {}) => ({ records: options.uncheckedOnly && server.checked ? [] : [record()] }),
    openNpcSection: async (seen: { revision: number }, section: string) =>
      section !== 'story'
        ? server.kept === 'ok' && section in server.notes
          ? { ok: true, value: { version: 1, kept: section, notes: server.notes[section], ...server.more[section] }, handle: { revision: 1 } }
          : { ok: false, reason: server.kept === 'ok' ? 'missing' : server.kept }
        :
      server.story === 'ok' ? { ok: true, value: { version: 1, fields: { backstory: 'Born at sea.', secrets: server.secrets } }, handle: { revision: seen.revision } } : { ok: false, reason: server.story },
    saveNpcSection: async (_campaign: string, _npc: string, section: string, { fields, kept, notes, version, ...more }: { version: number; fields: { backstory: string; secrets: string }; kept?: string; notes?: string }, handle: { revision: number }) => {
      if (section !== 'story') {
        expect([kept, version]).toEqual([section, 1]);
        step(section);
        server.notes[section] = notes ?? '';
        server.more[section] = more;
        return { revision: 2 };
      }
      if (handle.revision !== server.revision) throw new RequestError(409);
      expect(fields.backstory).toBe('Born at sea.');
      step('story');
      server.secrets = fields.secrets;
      return { revision: (server.revision += 1) };
    },
    confirmNpcStory: async (_campaign: string, _npc: string, revision: number) => {
      if (revision !== (server.story === 'missing' ? 0 : server.revision)) throw new RequestError(409);
      step('checked');
      server.checked = true;
    },
    deleteNpc: async () => void (server.gone = true),
  };
});

const NPC = vi.hoisted(() => '0193a1b2-0000-7000-8000-00000000c0de');
const OTHER = '0193a1b2-0000-7000-8000-00000000c0df';

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { NPC_SECRET_MAX, parseNpcSecret, withSheetText, type NpcBase } from '../secret';
import { changeNpcSecret, deleteNpcWithSecret, loadNpcBase, saveNpcBase, saveNpcSecret, fetchSettledNpcs, loadNpcSecret, npcSecretRowId, settleNpc, settleNpcStories } from '../secretStore';
import type { NpcRecord } from '../wire';

const key = new Uint8Array(32).fill(3);
const keys = { keys: { dm: { key, version: 1 } } } as unknown as CampaignKeys;
const dm = { userId: 'dm' } as unknown as Identity;
const settle = () => settleNpcStories('c', keys, dm);
const note = async () => (await loadNpcSecret('c', NPC, keys, dm)).text;
const row = (over: Partial<Row> & { text?: string } = {}): Row => ({ id: 'row', revision: 1, createdAt: '0', payload: { v: 1, npcId: NPC, text: over.text ?? 'Is a spy.' }, ...over });

beforeEach(() => {
  Object.assign(server, { rows: [], secrets: 'Is a spy.', revision: 1, checked: false, story: 'ok', steps: [], breakAt: '', gone: false, notes: {}, more: {}, kept: 'ok' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('the note', () => {
  it('reads only what it knows', () => {
    const value = { v: 1, npcId: NPC, text: '' };
    expect(parseNpcSecret(value)).toEqual(value);
    for (const wrong of [{ ...value, v: 2 }, { ...value, npcId: 'x' }, { ...value, more: 1 }, { ...value, text: 1 }, { ...value, text: 'a'.repeat(NPC_SECRET_MAX + 1) }]) expect(parseNpcSecret(wrong)).toBeNull();
  });

  it('reads the creature the values come from, with or without a fingerprint', () => {
    const assigned = '00000000-0000-7000-8000-000000000001';
    const read = (base: unknown) => parseNpcSecret({ v: 1, npcId: NPC, text: '', base });
    for (const base of [{ assigned, ref: 'srd:goblin-warrior', print: 'ab'.repeat(32) }, { assigned, ref: `campaign:${assigned}` }, { assigned, ref: 'commoner' }]) expect(read(base)?.base).toEqual(base);
    for (const base of [null, 'srd:wolf', {}, { ref: 'srd:wolf' }, { assigned: 'x', ref: 'srd:wolf' }, { assigned, ref: 'Goblin Warrior' }, { assigned, ref: 'srd:Wolf' }, { assigned, ref: 'campaign:1' }, { assigned, ref: `srd:${'a'.repeat(200)}` }, { assigned, ref: 'srd:wolf', print: 'ab' }, { assigned, ref: 'srd:wolf', name: 'Wolf' }]) expect(read(base)).toBeNull();
  });

  it('takes a text from the sheet once', () => {
    expect(withSheetText('', ' Is a spy. ')).toBe('Is a spy.');
    expect(withSheetText('Owes money.', 'Is a spy.')).toBe('Owes money.\n\nIs a spy.');
    expect(withSheetText('Owes money.\n\nIs a spy.', 'Is a spy.')).toBe('Owes money.\n\nIs a spy.');
    expect(withSheetText('Owes money.', '  ')).toBe('Owes money.');
  });
});

describe('a character that became an NPC', () => {
  it('has its text in the note before the story loses it, and is marked last', async () => {
    await settle();
    expect(server.steps).toEqual(['note', 'story', 'checked']);
    expect(await note()).toBe('Is a spy.');
    expect(server.secrets).toBe('');
    expect(rows()[0].id).toBe(await npcSecretRowId('c', NPC, key));
    await settle();
    expect(server.steps).toHaveLength(3);
  });

  it.each(['note', 'story', 'checked'])('loses nothing when it stops at "%s", and goes on from there', async (at) => {
    server.breakAt = at;
    await settle();
    expect(server.checked).toBe(false);
    expect([server.secrets, await note()]).toContain('Is a spy.');
    server.breakAt = '';
    await settle();
    expect(server.checked).toBe(true);
    expect(server.secrets).toBe('');
    expect(await note()).toBe('Is a spy.');
  });

  it('takes the notes of its player along, and leaves what is noted later', async () => {
    server.notes = { sheet: 'Owes money.', state: 'Fears the baron.' };
    await settle();
    expect(server.steps).toEqual(['note', 'sheet', 'state', 'story', 'checked']);
    expect(await note()).toBe('Is a spy.\n\nOwes money.\n\nFears the baron.');
    expect(server.notes).toEqual({ sheet: '', state: '' });
    server.notes.state = 'New.';
    await settle();
    await fetchSettledNpcs('c', 'npc', keys, dm);
    expect(server.notes.state).toBe('New.');
  });

  it.each(['note', 'sheet', 'state', 'story', 'checked'])('keeps those notes when it stops at "%s", and has each once in the end', async (at) => {
    server.notes = { sheet: 'Owes money.', state: 'Fears the baron.' };
    server.breakAt = at;
    await settle();
    expect(server.checked).toBe(false);
    server.breakAt = '';
    await settle();
    expect(await note()).toBe('Is a spy.\n\nOwes money.\n\nFears the baron.');
    expect(server.notes).toEqual({ sheet: '', state: '' });
  });

  it('takes along what was noted about companions and for the next turn, each with its name', async () => {
    server.secrets = '';
    server.notes = { sheet: '', state: '' };
    server.more = {
      sheet: { companions: [{ id: 'a', creature: 'srd:monster:wolf', name: 'Fang' }] },
      state: { turnNote: 'Flee.', summons: [{ id: 'b', creature: 'srd:monster:owl', name: 'Hoot', spell: 'find-familiar' }], companions: { a: { damage: 3, tempHp: 0, tempMax: 0, notes: 'Stolen.' }, b: { damage: 0, tempHp: 0, tempMax: 0, notes: 'Listens.' }, c: { damage: 1, tempHp: 0, tempMax: 0, notes: 'Gone.' } } },
    };
    server.breakAt = 'state';
    await settle();
    server.breakAt = '';
    await settle();
    expect(await note()).toBe('Flee.\n\nFang: Stolen.\n\nHoot: Listens.\n\nGone.');
    expect(server.steps).toEqual(['note', 'state', 'checked']);
    expect(JSON.stringify(server.more.state)).not.toMatch(/notes|turnNote/);
    expect(server.more.state).toMatchObject({ companions: { a: { damage: 3 }, c: { damage: 1 } }, summons: [{ name: 'Hoot' }] });
  });

  it('is settled before its sheet is given away, and says when that fails', async () => {
    await settleNpc('c', OTHER, keys, dm);
    expect(server.steps).toEqual([]);
    server.breakAt = 'note';
    await expect(settleNpc('c', NPC, keys, dm)).rejects.toThrow();
    server.breakAt = '';
    await settleNpc('c', NPC, keys, dm);
    expect(server.checked).toBe(true);
    server.breakAt = 'note';
    await settleNpc('c', NPC, keys, dm);
  });

  it('waits while its sheet is locked, and goes on without a damaged one', async () => {
    server.kept = 'locked';
    await settle();
    expect(server.steps).toEqual([]);
    server.kept = 'damaged';
    await settle();
    expect(server.steps).toEqual(['note', 'story', 'checked']);
  });

  it('is only marked when nothing stands there', async () => {
    server.secrets = '';
    await settle();
    expect(server.steps).toEqual(['checked']);
    Object.assign(server, { checked: false, story: 'missing', steps: [] });
    await settle();
    expect(server.steps).toEqual(['checked']);
  });

  it.each(['damaged', 'locked'])('stays unmarked while its story is %s', async (story) => {
    server.story = story;
    await settle();
    expect(server.steps).toEqual([]);
  });

  it('stays as it is while a row of notes is closed to these keys', async () => {
    server.rows = [row({ closed: 'no-key' })];
    await settle();
    expect(server.steps).toEqual([]);
    expect(server.secrets).toBe('Is a spy.');
  });

  it('is settled before its page shows it, once for page and background', async () => {
    const [list] = await Promise.all([fetchSettledNpcs('c', 'npc', keys, dm), settle()]);
    expect(server.steps).toEqual(['note', 'story', 'checked']);
    expect(list.records[0]).toMatchObject({ revision: 2 });
  });
});

describe('changes of the note', () => {
  it('keeps the creature the values come from', async () => {
    const base: NpcBase = { assigned: OTHER, ref: 'srd:wolf' };
    server.rows = [row({ payload: { v: 1, npcId: NPC, text: 'Old', base } })];
    await changeNpcSecret('c', NPC, () => 'New', keys, dm);
    expect(rows()[0].payload).toEqual({ v: 1, npcId: NPC, text: 'New', base });
  });

  it('notes the creature beside the text and takes it away again', async () => {
    const base: NpcBase = { assigned: OTHER, ref: 'srd:wolf' };
    await saveNpcBase('c', NPC, null, keys, dm);
    expect(rows()).toEqual([]);
    await saveNpcBase('c', NPC, base, keys, dm);
    await saveNpcBase('c', NPC, base, keys, dm);
    expect(rows()).toMatchObject([{ revision: 1, payload: { text: '', base } }]);
    await changeNpcSecret('c', NPC, () => 'New', keys, dm);
    expect(await loadNpcBase('c', NPC, keys, dm)).toEqual(base);
    await saveNpcBase('c', NPC, null, keys, dm);
    expect(rows()[0].payload).toEqual({ v: 1, npcId: NPC, text: 'New' });
  });

  it('writes over the stored row and never touches the one of another NPC', async () => {
    server.rows = [row({ id: 'other', payload: { v: 1, npcId: OTHER, text: 'Theirs' } }), row()];
    await changeNpcSecret('c', NPC, () => 'New', keys, dm);
    expect(rows().map((entry) => entry.payload.text).sort()).toEqual(['New', 'Theirs']);
  });

  it('applies the change again after another DM role was faster', async () => {
    const id = await npcSecretRowId('c', NPC, key);
    let first = true;
    await changeNpcSecret('c', NPC, (text) => {
      if (first) server.rows = [row({ id, text: 'Theirs' })];
      first = false;
      return withSheetText(text, 'Mine');
    }, keys, dm);
    expect(await note()).toBe('Theirs\n\nMine');
  });

  it('writes over a damaged row that holds the id', async () => {
    server.rows = [row({ id: await npcSecretRowId('c', NPC, key), closed: 'damaged' })];
    await changeNpcSecret('c', NPC, () => 'New', keys, dm);
    expect(await note()).toBe('New');
  });

  it('refuses a text typed over an older note, and keeps the newer one', async () => {
    server.rows = [row({ text: 'Is a spy. Owes money.' })];
    await expect(saveNpcSecret('c', NPC, { shown: 'Is a spy.', text: 'Is no spy.' }, keys, dm)).rejects.toMatchObject({ name: 'NpcSecretChanged' });
    expect(await note()).toBe('Is a spy. Owes money.');
    await saveNpcSecret('c', NPC, { shown: 'Is a spy. Owes money.', text: 'Is no spy.' }, keys, dm);
    expect(await note()).toBe('Is no spy.');
    // The same text from both is no conflict
    await saveNpcSecret('c', NPC, { shown: 'Is a spy.', text: 'Is no spy. ' }, keys, dm);
    expect(rows()).toHaveLength(1);
  });

  it('refuses it also when the other one saves at the same moment', async () => {
    server.rows = [row()];
    const both = await Promise.allSettled(['A', 'B'].map((text) => saveNpcSecret('c', NPC, { shown: 'Is a spy.', text }, keys, dm)));
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('knows a text that still stood in the story', async () => {
    server.rows = [row({ text: 'Owes money.' })];
    await saveNpcSecret('c', NPC, { shown: 'Owes money.\n\nIs a spy.', text: 'Both', fromSheet: 'Is a spy.' }, keys, dm);
    expect(await note()).toBe('Both');
  });

  it('goes with the NPC, a damaged one too, and never the one of another', async () => {
    server.rows = [row(), row({ id: await npcSecretRowId('c', NPC, key), closed: 'damaged' }), row({ id: 'other', payload: { v: 1, npcId: OTHER, text: 'Theirs' } })];
    await deleteNpcWithSecret({ id: NPC, campaignId: 'c' } as NpcRecord, keys, dm);
    expect(server.gone).toBe(true);
    expect(rows().map(({ id }) => id)).toEqual(['other']);
  });
});
