import { describe, expect, it } from 'vitest';
import {
  base64ByteLength,
  base64ToBytea,
  byteaToBase64,
  envelopeToSectionColumns,
  isWrappedKey,
  readJsonBody,
  sectionRowToEnvelope,
  toCharacterSection,
  toCharacterStatus,
} from '../wire';
import { characterEditPath, characterPath } from '../paths';

const b64 = (length: number, fill = 7) => Buffer.from(new Uint8Array(length).fill(fill)).toString('base64');

describe('bytea conversion', () => {
  it('round-trips base64 through the PostgREST hex format', () => {
    const value = Buffer.from([0, 1, 254, 255, 16]).toString('base64');
    expect(base64ToBytea(value)).toBe('\\x0001feff10');
    expect(byteaToBase64('\\x0001feff10')).toBe(value);
    expect(byteaToBase64('\\x0001FEFF10')).toBe(value);
  });

  it('rejects malformed hex', () => {
    expect(byteaToBase64('0001')).toBeNull();
    expect(byteaToBase64('\\x001')).toBeNull();
    expect(byteaToBase64('\\xzz')).toBeNull();
    expect(byteaToBase64(12)).toBeNull();
  });
});

describe('section rows', () => {
  const envelope = { v: 1 as const, iv: b64(12), ct: b64(1024), sig: b64(3374), keyVersion: 1, revision: 3 };

  it('converts an envelope to columns and back', () => {
    const columns = envelopeToSectionColumns(envelope);
    expect(sectionRowToEnvelope({ section: 'card', ...columns })).toEqual(envelope);
  });

  it('rejects rows that do not form a valid envelope', () => {
    const columns = envelopeToSectionColumns({ ...envelope, ct: b64(1000) });
    expect(sectionRowToEnvelope({ section: 'card', ...columns })).toBeNull();
  });
});

describe('limits and narrowing', () => {
  it('measures base64 lengths', () => {
    expect(base64ByteLength(b64(1181), 2048)).toBe(1181);
    expect(base64ByteLength(b64(2049), 2048)).toBeNull();
    expect(base64ByteLength('', 2048)).toBeNull();
    expect(base64ByteLength('abc', 2048)).toBeNull();
    expect(isWrappedKey(b64(61))).toBe(true);
    expect(isWrappedKey(b64(3000))).toBe(false);
  });

  it('narrows statuses and sections', () => {
    expect(toCharacterStatus('complete')).toBe('complete');
    expect(toCharacterStatus('done')).toBeNull();
    expect(toCharacterSection('story')).toBe('story');
    expect(toCharacterSection('notes')).toBeNull();
  });
});

describe('readJsonBody', () => {
  const request = (body: string, headers: Record<string, string> = {}) => new Request('http://x', { method: 'PUT', body, headers });

  it('parses bodies within the limit', async () => {
    expect(await readJsonBody(request('{"a":1}'), 100)).toEqual({ ok: true, value: { a: 1 } });
  });

  it('rejects bodies above the limit, declared or actual', async () => {
    expect(await readJsonBody(request('{}', { 'content-length': '5000' }), 100)).toEqual({ ok: false, status: 413 });
    expect(await readJsonBody(request(`"${'x'.repeat(200)}"`), 100)).toEqual({ ok: false, status: 413 });
  });

  it('rejects invalid JSON', async () => {
    expect(await readJsonBody(request('{'), 100)).toEqual({ ok: false, status: 400 });
  });
});

describe('paths', () => {
  it('builds character URLs from public ids', () => {
    expect(characterPath('a1b2c3d4e5')).toBe('/characters/a1b2c3d4e5');
    expect(characterEditPath('a1b2c3d4e5')).toBe('/characters/a1b2c3d4e5/edit');
  });
});
