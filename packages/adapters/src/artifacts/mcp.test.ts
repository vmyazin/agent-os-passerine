import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { describe, expect, it, vi } from 'vitest';

import {
  createArtifactCapabilityIssuer,
  createArtifactCapabilityVerifier,
} from '@agentos/core';

import { createInMemoryArtifactStorage } from './in-memory.js';
import { createDomainArtifactCapabilityQuotaStore } from './quota.js';
import {
  ARTIFACT_MCP_PROTOCOL_VERSION,
  createArtifactMcpHandler,
  type ArtifactMcpHandler,
} from './mcp.js';
import { InMemoryDomainRepository } from '../persistence/in-memory.js';

const now = new Date('2026-08-17T00:00:00.000Z');
const key = { keyId: 'primary', secret: 'p'.repeat(32) };
const issuer = createArtifactCapabilityIssuer(key);
const token = issuer.issue(
  {
    purpose: 'agent-artifact-access',
    audience: 'artifact-mcp',
    methods: ['artifact.get', 'artifact.put', 'artifact.list'],
    projectId: 'project-1',
    runId: 'run-1',
    stepId: 'step-1',
    prefix: 'spec',
    maxBytes: 1024,
    maxCalls: 100,
    maxCumulativeBytes: 16 * 1024,
    notBefore: now.toISOString(),
    expiresAt: '2026-08-17T00:10:00.000Z',
    nonce: 'nonce-1234567890',
  },
  now,
);

function fixture(
  options: { maxRequestBytes?: number; maxResponseBytes?: number } = {},
) {
  const storage = createInMemoryArtifactStorage({ now: () => now });
  const repository = new InMemoryDomainRepository();
  return {
    storage,
    repository,
    handler: createArtifactMcpHandler({
      store: storage.store,
      quotaStore: createDomainArtifactCapabilityQuotaStore(repository),
      capabilityVerifier: createArtifactCapabilityVerifier({ keys: [key] }),
      audience: 'artifact-mcp',
      allowedOrigins: ['https://control.agentos.test'],
      now: () => now,
      ...options,
    }),
  };
}

function request(
  body: unknown,
  options: {
    token?: string;
    origin?: string | null;
    contentType?: string;
    accept?: string;
    sessionId?: string;
    protocolVersion?: string | null;
    method?: string;
  } = {},
): Request {
  const headers = new Headers({
    authorization: `Bearer ${options.token ?? token}`,
    'content-type': options.contentType ?? 'application/json',
    accept: options.accept ?? 'application/json, text/event-stream',
  });
  if (options.origin !== null)
    headers.set('origin', options.origin ?? 'https://control.agentos.test');
  if (options.sessionId !== undefined)
    headers.set('mcp-session-id', options.sessionId);
  if (options.protocolVersion !== null && options.protocolVersion !== undefined)
    headers.set('mcp-protocol-version', options.protocolVersion);
  return new Request('https://control.agentos.test/api/mcp/artifacts', {
    method: options.method ?? 'POST',
    headers,
    ...(options.method === 'DELETE' ? {} : { body: JSON.stringify(body) }),
  });
}

async function initialized(
  handler: ArtifactMcpHandler,
  origin: string | null = 'https://control.agentos.test',
) {
  const response = await handler(
    request(
      {
        jsonrpc: '2.0',
        id: 'init',
        method: 'initialize',
        params: {
          protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'test-client', version: '1.0.0' },
        },
      },
      { origin },
    ),
  );
  expect(response.headers.get('mcp-session-id')).toBeNull();
  expect((await response.json()) as object).toMatchObject({
    result: { protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION },
  });
  const notification = await handler(
    request(
      {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
        params: {},
      },
      { origin, protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION },
    ),
  );
  expect(notification.status).toBe(202);
  return (body: unknown, overrides: { protocolVersion?: string | null } = {}) =>
    handler(
      request(body, {
        origin,
        protocolVersion:
          overrides.protocolVersion === undefined
            ? ARTIFACT_MCP_PROTOCOL_VERSION
            : overrides.protocolVersion,
      }),
    );
}

describe('Artifact MCP handler', () => {
  it('is stateless across cold handlers and implements ping plus ignored notifications', async () => {
    const storage = createInMemoryArtifactStorage({ now: () => now });
    const repository = new InMemoryDomainRepository();
    const freshHandler = () =>
      createArtifactMcpHandler({
        store: storage.store,
        quotaStore: createDomainArtifactCapabilityQuotaStore(repository),
        capabilityVerifier: createArtifactCapabilityVerifier({ keys: [key] }),
        audience: 'artifact-mcp',
        allowedOrigins: ['https://control.agentos.test'],
        now: () => now,
      });
    const initialize = await freshHandler()(
      request({
        jsonrpc: '2.0',
        id: 'cold-init',
        method: 'initialize',
        params: {
          protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'cold', version: '1' },
        },
      }),
    );
    expect(initialize.headers.get('mcp-session-id')).toBeNull();
    const headers = { protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION };
    for (const method of [
      'notifications/initialized',
      'notifications/cancelled',
      'notifications/unknown',
    ]) {
      const notification = await freshHandler()(
        request({ jsonrpc: '2.0', method, params: {} }, headers),
      );
      expect(notification.status).toBe(202);
      expect(await notification.text()).toBe('');
    }
    const ping = await freshHandler()(
      request(
        { jsonrpc: '2.0', id: 'cold-ping', method: 'ping', params: {} },
        headers,
      ),
    );
    expect(await ping.json()).toMatchObject({ result: {} });
  });

  it('atomically enforces one durable call across concurrent cold handlers', async () => {
    const storage = createInMemoryArtifactStorage({ now: () => now });
    const repository = new InMemoryDomainRepository();
    const list = vi.fn(storage.store.list.bind(storage.store));
    const meteredStore = { ...storage.store, list };
    const limitedToken = issuer.issue(
      {
        purpose: 'agent-artifact-access',
        audience: 'artifact-mcp',
        methods: ['artifact.list'],
        projectId: 'project-1',
        runId: 'run-1',
        stepId: 'step-1',
        maxBytes: 1024,
        maxCalls: 1,
        maxCumulativeBytes: 1024,
        notBefore: now.toISOString(),
        expiresAt: '2026-08-17T00:10:00.000Z',
        nonce: 'quota-cold-123456',
      },
      now,
    );
    const handler = () =>
      createArtifactMcpHandler({
        store: meteredStore,
        quotaStore: createDomainArtifactCapabilityQuotaStore(repository),
        capabilityVerifier: createArtifactCapabilityVerifier({ keys: [key] }),
        audience: 'artifact-mcp',
        allowedOrigins: ['https://control.agentos.test'],
        now: () => now,
      });
    const invoke = (id: string) =>
      handler()(
        request(
          {
            jsonrpc: '2.0',
            id,
            method: 'tools/call',
            params: { name: 'artifact.list', arguments: {} },
          },
          {
            token: limitedToken,
            protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION,
          },
        ),
      );
    const responses = await Promise.all([invoke('one'), invoke('two')]);
    const bodies = await Promise.all(
      responses.map((response) => response.json()),
    );
    expect(bodies.filter((body) => 'result' in (body as object))).toHaveLength(
      1,
    );
    expect(bodies.filter((body) => 'error' in (body as object))).toHaveLength(
      1,
    );
    expect(list).toHaveBeenCalledTimes(1);
    const replay = await invoke('one');
    expect(await replay.json()).toMatchObject({
      error: { code: -32002 },
    });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('conforms through the exact-pinned official MCP client', async () => {
    const storage = createInMemoryArtifactStorage({ now: () => now });
    const repository = new InMemoryDomainRepository();
    const freshHandler = () =>
      createArtifactMcpHandler({
        store: storage.store,
        quotaStore: createDomainArtifactCapabilityQuotaStore(repository),
        capabilityVerifier: createArtifactCapabilityVerifier({ keys: [key] }),
        audience: 'artifact-mcp',
        allowedOrigins: ['https://control.agentos.test'],
        now: () => now,
      });
    const transport = new StreamableHTTPClientTransport(
      new URL('https://control.agentos.test/api/mcp/artifacts'),
      {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
        fetch: async (_url, init) =>
          freshHandler()(
            new Request('https://control.agentos.test/api/mcp/artifacts', init),
          ),
      },
    );
    const client = new Client({ name: 'official-sdk-test', version: '1.0.0' });
    // SDK 1.30.0's declaration is internally incompatible with
    // exactOptionalPropertyTypes; keep that type quirk at this test boundary.
    await client.connect(
      transport as unknown as Parameters<Client['connect']>[0],
    );
    await expect(client.ping()).resolves.toEqual({});
    const listed = await client.listTools();
    // Advertised names use underscores (Managed Agents rejects dots); the
    // dotted spellings remain accepted on tools/call.
    expect(listed.tools.map((tool) => tool.name)).toEqual([
      'artifact_get',
      'artifact_put',
      'artifact_list',
    ]);
    const stored = await client.callTool({
      name: 'artifact.put',
      arguments: {
        artifactId: 'spec-official',
        version: 1,
        mediaType: 'text/plain',
        contentBase64: Buffer.from('sdk').toString('base64'),
      },
    });
    expect(stored).toMatchObject({
      isError: false,
      structuredContent: { metadata: { artifactId: 'spec-official' } },
    });
    await client.close();
  });

  it('requires complete initialize fields and lifecycle protocol headers', async () => {
    const { handler } = fixture();
    for (const params of [
      {},
      { protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION },
    ]) {
      const response = await handler(
        request({ jsonrpc: '2.0', id: 1, method: 'initialize', params }),
      );
      expect((await response.json()) as object).toMatchObject({
        error: { code: -32602 },
      });
    }
    const call = await initialized(handler);
    for (const protocolVersion of [null, '2024-11-05']) {
      const response = await call(
        { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
        { protocolVersion },
      );
      expect(response.status).toBe(400);
    }
  });

  it('rejects a JSON artifact whose body is not JSON, in-session', async () => {
    const { handler } = fixture();
    const call = await initialized(handler);
    // The exact shape that killed a real run: an agent embedding a regex in
    // test source wrote the invalid JSON escape \# inside a string. The body
    // is well-formed base64 of valid UTF-8, so every other check passes it.
    const body =
      '{"version":"definition-of-done-v2","acceptanceTests":' +
      '[{"content":"const re = /<a[\\#\']\\\\/setup/g;"}]}';
    expect(() => JSON.parse(body)).toThrow();
    const response = await call({
      jsonrpc: '2.0',
      id: 'bad-json',
      method: 'tools/call',
      params: {
        name: 'artifact.put',
        arguments: {
          artifactId: 'spec-main',
          version: 1,
          mediaType: 'application/json',
          contentBase64: Buffer.from(body, 'utf8').toString('base64'),
        },
      },
    });
    const payload = (await response.json()) as {
      error?: { code: number; message: string };
    };
    expect(payload.error?.code).toBe(-32602);
    // The agent is the only party that can fix it, so it is told what broke.
    expect(payload.error?.message).toMatch(/valid JSON/);

    // A well-formed JSON body of the same media type still stores normally.
    const good = await call({
      jsonrpc: '2.0',
      id: 'good-json',
      method: 'tools/call',
      params: {
        name: 'artifact.put',
        arguments: {
          artifactId: 'spec-main',
          version: 1,
          mediaType: 'application/json',
          contentBase64: Buffer.from('{"ok":true}', 'utf8').toString('base64'),
        },
      },
    });
    expect((await good.json()) as object).toMatchObject({
      result: { structuredContent: { metadata: { sizeBytes: 11 } } },
    });
  });

  it('tells the agent which rule a rejected put broke', async () => {
    const { handler } = fixture();
    const call = await initialized(handler);
    // Each of these cleared the transport and argument checks and died inside
    // artifact validation, where the reason used to be replaced by a flat
    // "artifact request is invalid". A real run spent its remaining attempts
    // re-sending the identical call, because nothing in the answer said what
    // to change.
    const cases: readonly (readonly [
      string,
      Record<string, unknown>,
      RegExp,
    ])[] = [
      [
        'digest',
        {
          artifactId: 'spec-main',
          version: 1,
          mediaType: 'text/plain',
          contentBase64: Buffer.from('hello').toString('base64'),
          digest: `sha256:${'a'.repeat(64)}`,
        },
        /digest/i,
      ],
      [
        'media-type',
        {
          artifactId: 'spec-main',
          version: 1,
          mediaType: 'text/html',
          contentBase64: Buffer.from('<p>no</p>').toString('base64'),
        },
        /media type/i,
      ],
      [
        'artifact-id',
        {
          // Inside the granted prefix, so this is a validation failure rather
          // than a scope denial: a trailing dot is not a canonical segment.
          artifactId: 'spec-main.',
          version: 1,
          mediaType: 'text/plain',
          contentBase64: Buffer.from('hello').toString('base64'),
        },
        /segment/i,
      ],
    ];
    for (const [id, args, expected] of cases) {
      const response = await call({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name: 'artifact.put', arguments: args },
      });
      const payload = (await response.json()) as {
        error?: { code: number; message: string };
      };
      expect(payload.error?.code).toBe(-32602);
      expect(payload.error?.message).toMatch(expected);
    }
  });

  it('puts, gets, and lists without allowing request scope overrides', async () => {
    const { handler } = fixture();
    const call = await initialized(handler);
    const bad = await call({
      jsonrpc: '2.0',
      id: 'bad',
      method: 'tools/call',
      params: {
        name: 'artifact.put',
        arguments: {
          projectId: 'project-2',
          artifactId: 'spec-main',
          version: 1,
          mediaType: 'text/plain',
          contentBase64: Buffer.from('hello').toString('base64'),
        },
      },
    });
    expect((await bad.json()) as object).toMatchObject({
      error: { code: -32602 },
    });

    const put = await call({
      jsonrpc: '2.0',
      id: 'put',
      method: 'tools/call',
      params: {
        name: 'artifact.put',
        arguments: {
          artifactId: 'spec-main',
          version: 1,
          mediaType: 'text/plain',
          contentBase64: Buffer.from('hello').toString('base64'),
        },
      },
    });
    const putBody = (await put.json()) as {
      result: {
        content: Array<{ text: string }>;
        structuredContent: { metadata: { key: string } };
      };
    };
    expect(putBody.result).toMatchObject({
      isError: false,
      structuredContent: { metadata: { projectId: 'project-1' } },
    });
    expect(putBody.result.content[0]!.text).not.toContain('contentBase64');
    const artifactKey = putBody.result.structuredContent.metadata.key;

    const get = await call({
      jsonrpc: '2.0',
      id: 'get',
      method: 'tools/call',
      params: {
        name: 'artifact.get',
        arguments: { key: artifactKey },
      },
    });
    const getBody = (await get.json()) as {
      result: {
        content: Array<{ text: string }>;
        structuredContent: { contentBase64: string };
      };
    };
    expect(
      Buffer.from(
        getBody.result.structuredContent.contentBase64,
        'base64',
      ).toString(),
    ).toBe('hello');
    expect(getBody.result.content[0]!.text).not.toContain('aGVsbG8=');
  });

  it('allows authenticated remote clients without Origin but rejects a present unapproved Origin', async () => {
    const { handler } = fixture();
    await initialized(handler, null);
    const denied = await handler(
      request(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: 'x', version: '1' },
          },
        },
        { origin: 'https://evil.example' },
      ),
    );
    expect(denied.status).toBe(403);
  });

  it('rejects wrong schemas, delete tools, batches, and oversized transport bodies', async () => {
    const { handler } = fixture({ maxRequestBytes: 512 });
    const call = await initialized(handler);
    for (const args of [{ key: 'x', unexpected: true }, []]) {
      const response = await call({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'artifact.get', arguments: args },
      });
      expect((await response.json()) as object).toMatchObject({
        error: { code: -32602 },
      });
    }
    const deleted = await call({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'artifact.delete', arguments: {} },
    });
    expect((await deleted.json()) as object).toMatchObject({
      error: { code: -32601 },
    });
    expect(
      (
        await handler(
          request([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }]),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handler(
          request({
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: {
              name: 'artifact.put',
              arguments: { contentBase64: 'a'.repeat(800) },
            },
          }),
        )
      ).status,
    ).toBe(413);
  });

  it('has no session lifecycle endpoint or artifact delete tool', async () => {
    const { handler } = fixture();
    const init = await handler(
      request({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'x', version: '1' },
        },
      }),
    );
    expect(init.headers.get('mcp-session-id')).toBeNull();
    const response = await handler(
      request(undefined, {
        method: 'DELETE',
        protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION,
      }),
    );
    expect(response.status).toBe(405);
  });

  it('accepts the capability byte boundary and rejects one byte over before storage', async () => {
    const { handler, storage } = fixture();
    const call = await initialized(handler);
    const invoke = (size: number, version: number) =>
      call({
        jsonrpc: '2.0',
        id: size,
        method: 'tools/call',
        params: {
          name: 'artifact.put',
          arguments: {
            artifactId: 'spec-boundary',
            version,
            mediaType: 'application/octet-stream',
            contentBase64: Buffer.alloc(size).toString('base64'),
          },
        },
      });
    expect((await (await invoke(1024, 1)).json()) as object).toMatchObject({
      result: { isError: false },
    });
    expect((await (await invoke(1025, 2)).json()) as object).toMatchObject({
      error: { code: -32602 },
    });
    expect(
      (
        await storage.store.list({
          scope: { projectId: 'project-1', runId: 'run-1', stepId: 'step-1' },
        })
      ).items,
    ).toHaveLength(1);
  });

  it('returns a bounded sanitized response when the configured response cap is too small', async () => {
    const { handler } = fixture({ maxResponseBytes: 128 });
    const init = await handler(
      request({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: ARTIFACT_MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'test', version: '1' },
        },
      }),
    );
    expect(init.status).toBe(500);
    const text = await init.text();
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(128);
    expect(text).not.toContain('stack');
    expect(text).not.toContain(token);
  });
});
