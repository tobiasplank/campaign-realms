import { describe, expect, it } from 'vitest';
import { PassThrough } from 'node:stream';
import { isCancelled } from '../cancel';
import { handle, parseRequest, ERRORS, serve, type ServerDefinition } from '../protocol';

const server: ServerDefinition = {
  name: 'test',
  version: '1',
  instructions: 'hi',
  tools: () => [
    { name: 'echo', title: 'Echo', description: 'd', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, readOnly: true, call: async (input) => ({ text: JSON.stringify(input) }) },
    { name: 'boom', title: 'Boom', description: 'd', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, call: async () => Promise.reject(new Error('nope')) },
  ],
  resources: () => [{ uri: 'realm://guide', name: 'g', description: 'd', mimeType: 'text/markdown', read: async () => '# Guide' }],
  prompts: () => [{ name: 'p', title: 'P', description: 'd', arguments: [{ name: 'campaign', description: 'c', required: true }], render: (args) => `for ${args.campaign}` }],
};

const request = (method: string, params: Record<string, unknown> = {}) => ({ id: 1, method, params });

describe('MCP protocol (plan MCP server, M1)', () => {
  it('parses requests strictly', () => {
    expect(parseRequest('{')).toEqual({ error: ERRORS.parse, id: null });
    expect(parseRequest('{"jsonrpc":"1.0","id":3,"method":"x"}')).toEqual({ error: ERRORS.invalidRequest, id: 3 });
    expect(parseRequest('{"jsonrpc":"2.0","id":3,"method":"x","params":[]}')).toEqual({ error: ERRORS.invalidParams, id: 3 });
    expect(parseRequest('{"jsonrpc":"2.0","method":"notifications/initialized"}')).toEqual({ id: null, method: 'notifications/initialized', params: {} });
  });

  it('negotiates the protocol version and lists tools with annotations', async () => {
    expect(await handle(server, request('initialize', { protocolVersion: '2024-11-05' }))).toMatchObject({ result: { protocolVersion: '2024-11-05', instructions: 'hi' } });
    expect(await handle(server, request('initialize', { protocolVersion: '1999-01-01' }))).toMatchObject({ result: { protocolVersion: '2025-06-18' } });
    expect(await handle(server, request('tools/list'))).toMatchObject({ result: { tools: [{ name: 'echo', annotations: { readOnlyHint: true } }, { name: 'boom' }] } });
    expect(await handle(server, { id: null, method: 'ping', params: {} })).toBeNull();
  });

  it('calls tools and turns failures into tool errors', async () => {
    expect(await handle(server, request('tools/call', { name: 'echo', arguments: { a: 1 } }))).toMatchObject({ result: { content: [{ text: '{"a":1}' }], isError: false } });
    // Nothing beside the text: some clients would show the model only the structured part
    expect(await handle(server, request('tools/call', { name: 'echo', arguments: { a: 1 } }))).toEqual({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{"a":1}' }], isError: false } });
    expect(await handle(server, request('tools/call', { name: 'boom' }))).toMatchObject({ result: { content: [{ text: 'nope' }], isError: true } });
    expect(await handle(server, request('tools/call', { name: 'missing' }))).toMatchObject({ error: { code: ERRORS.invalidParams } });
    expect(await handle(server, request('tools/call', { name: 'echo', arguments: [] }))).toMatchObject({ error: { code: ERRORS.invalidParams } });
  });

  it('stops a call the client cancels and answers the others', async () => {
    const seen: string[] = [];
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow: ServerDefinition = {
      ...server,
      tools: () => [
        {
          name: 'slow', title: 'Slow', description: 'd', inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          call: async (input) => {
            await held;
            seen.push(`${String(input.name)} ${isCancelled() ? 'cancelled' : 'goes on'}`);
            return { text: String(input.name) };
          },
        },
      ],
    };
    const input = new PassThrough();
    const output = new PassThrough();
    serve(slow, input, output);
    const send = (message: Record<string, unknown>) => input.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
    send({ id: 7, method: 'tools/call', params: { name: 'slow', arguments: { name: 'a' } } });
    send({ id: 8, method: 'tools/call', params: { name: 'slow', arguments: { name: 'b' } } });
    send({ method: 'notifications/cancelled', params: { requestId: 7, reason: 'user' } });
    send({ method: 'notifications/cancelled', params: { requestId: 99 } });
    await new Promise((resolve) => setImmediate(resolve));
    release();
    await new Promise((resolve) => setImmediate(resolve));
    expect(seen).toEqual(['a cancelled', 'b goes on']);
    const answers = String(output.read()).trim().split('\n').map((line): unknown => JSON.parse(line));
    expect(answers).toMatchObject([{ id: 8 }]);
  });

  it('reads resources and renders prompts with required arguments', async () => {
    expect(await handle(server, request('resources/read', { uri: 'realm://guide' }))).toMatchObject({ result: { contents: [{ text: '# Guide' }] } });
    expect(await handle(server, request('prompts/get', { name: 'p', arguments: { campaign: 'abc' } }))).toMatchObject({ result: { messages: [{ content: { text: 'for abc' } }] } });
    expect(await handle(server, request('prompts/get', { name: 'p' }))).toMatchObject({ error: { code: ERRORS.invalidParams } });
    expect(await handle(server, request('nope'))).toMatchObject({ error: { code: ERRORS.methodNotFound } });
  });
});
