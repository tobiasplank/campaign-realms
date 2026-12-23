/**
 * The Model Context Protocol over stdio (plan
 * 20261215_plan_claude_mcp_server.md, M1): JSON-RPC 2.0, one message per
 * line. Our own small implementation with strict parsing instead of the
 * SDK: initialize, ping, tools, resources and prompts. Every incoming
 * message is parsed; anything unexpected gets a JSON-RPC error, never a
 * crash. Nothing here logs message contents (they hold campaign text).
 */
import { isObject } from '../../src/lib/validate';
import { runCancellable } from './cancel';

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

/** A JSON Schema object as tools publish it */
export type JsonSchema = { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };

/**
 * One complete text per answer, ids and links included. No structured part
 * beside it: some clients (Claude Code) show the model only that part when
 * both exist, so a sheet or rules text would be lost on the way (plan
 * 20261222_plan_assistant_reading_and_book_content.md, step 1).
 */
export interface ToolResult {
  text: string;
  isError?: boolean;
}

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  /** Changes nothing (read only) */
  readOnly?: boolean;
  /** Writes a call makes, for the write budget; default 1 for tools that write */
  writes?(input: Record<string, unknown>): number;
  call(input: Record<string, unknown>): Promise<ToolResult>;
}

export interface Resource {
  uri: string;
  name: string;
  description: string;
  mimeType: 'text/markdown' | 'application/json';
  read(): Promise<string>;
}

export interface PromptArgument {
  name: string;
  description: string;
  required: boolean;
}

export interface Prompt {
  name: string;
  title: string;
  description: string;
  arguments: PromptArgument[];
  render(args: Record<string, string>): string;
}

export interface ServerDefinition {
  name: string;
  version: string;
  instructions: string;
  tools: () => Tool[];
  resources: () => Resource[];
  prompts: () => Prompt[];
}

type Id = string | number;

export interface Request {
  id: Id | null;
  method: string;
  params: Record<string, unknown>;
}

export const ERRORS = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603 } as const;

/** Parses one line; null id marks a notification. Throws a code for malformed input. */
export function parseRequest(line: string): Request | { error: number; id: Id | null } {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return { error: ERRORS.parse, id: null };
  }
  if (!isObject(value) || value.jsonrpc !== '2.0' || typeof value.method !== 'string') {
    const id = isObject(value) && (typeof value.id === 'string' || typeof value.id === 'number') ? value.id : null;
    return { error: ERRORS.invalidRequest, id };
  }
  const id = typeof value.id === 'string' || typeof value.id === 'number' ? value.id : null;
  if (value.params !== undefined && !isObject(value.params)) return { error: ERRORS.invalidParams, id };
  return { id, method: value.method, params: isObject(value.params) ? value.params : {} };
}

const reply = (id: Id, result: unknown) => ({ jsonrpc: '2.0', id, result });
const fail = (id: Id | null, code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } });

/** Answers one request; null for notifications */
export async function handle(server: ServerDefinition, request: Request): Promise<unknown> {
  const { id, method, params } = request;
  if (id === null) return null;
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      const version = PROTOCOL_VERSIONS.find((item) => item === asked) ?? PROTOCOL_VERSIONS[0];
      return reply(id, {
        protocolVersion: version,
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false } },
        serverInfo: { name: server.name, version: server.version },
        instructions: server.instructions,
      });
    }
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, {
        tools: server.tools().map((tool) => ({
          name: tool.name,
          title: tool.title,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: { readOnlyHint: tool.readOnly === true, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const tool = server.tools().find((item) => item.name === params.name);
      if (!tool) return fail(id, ERRORS.invalidParams, `Unknown tool. This server has: ${server.tools().map((item) => item.name).join(', ')}. What none of them does stays in the app.`);
      const input = params.arguments === undefined ? {} : params.arguments;
      if (!isObject(input)) return fail(id, ERRORS.invalidParams, 'Arguments must be an object');
      try {
        const result = await tool.call(input);
        return reply(id, {
          content: [{ type: 'text', text: result.text }],
          isError: result.isError === true,
        });
      } catch (err) {
        // Tool errors go back to the model as text; the message never holds content
        return reply(id, { content: [{ type: 'text', text: err instanceof Error ? err.message : 'The tool failed.' }], isError: true });
      }
    }
    case 'resources/list':
      return reply(id, { resources: server.resources().map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })) });
    case 'resources/read': {
      const resource = server.resources().find((item) => item.uri === params.uri);
      if (!resource) return fail(id, ERRORS.invalidParams, 'Unknown resource');
      return reply(id, { contents: [{ uri: resource.uri, mimeType: resource.mimeType, text: await resource.read() }] });
    }
    case 'prompts/list':
      return reply(id, { prompts: server.prompts().map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) });
    case 'prompts/get': {
      const prompt = server.prompts().find((item) => item.name === params.name);
      if (!prompt) return fail(id, ERRORS.invalidParams, 'Unknown prompt');
      const raw = isObject(params.arguments) ? params.arguments : {};
      const args: Record<string, string> = {};
      for (const argument of prompt.arguments) {
        const value = raw[argument.name];
        if (typeof value === 'string') args[argument.name] = value;
        else if (argument.required) return fail(id, ERRORS.invalidParams, `Missing argument: ${argument.name}`);
      }
      return reply(id, { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text: prompt.render(args) } }] });
    }
    default:
      return fail(id, ERRORS.methodNotFound, 'Method not found');
  }
}

/** The request a `notifications/cancelled` names; null for any other message */
const cancelledId = (request: Request): Id | null => {
  if (request.id !== null || request.method !== 'notifications/cancelled') return null;
  const id = request.params.requestId;
  return typeof id === 'string' || typeof id === 'number' ? id : null;
};

/**
 * Reads stdin line by line and writes the answers to stdout, one per line.
 * A cancelled request writes nothing more (cancel.ts) and gets no answer.
 */
export function serve(server: ServerDefinition, input: NodeJS.ReadableStream, output: NodeJS.WritableStream): void {
  let buffer = '';
  const running = new Map<Id, AbortController>();
  const write = (message: unknown) => output.write(`${JSON.stringify(message)}\n`);
  input.setEncoding('utf8');
  input.on('data', (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (!line) continue;
      const request = parseRequest(line);
      if ('error' in request) {
        write(fail(request.id, request.error, 'Invalid message'));
        continue;
      }
      const { id } = request;
      if (id === null) {
        const cancelled = cancelledId(request);
        if (cancelled !== null) running.get(cancelled)?.abort();
        continue;
      }
      const controller = new AbortController();
      running.set(id, controller);
      void runCancellable(controller.signal, () => handle(server, request))
        .catch(() => fail(id, ERRORS.internal, 'Internal error'))
        .then((answer) => {
          running.delete(id);
          if (answer && !controller.signal.aborted) write(answer);
        });
    }
  });
}
