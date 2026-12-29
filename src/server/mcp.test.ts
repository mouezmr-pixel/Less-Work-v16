import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerMcp } from './mcp.ts';

test('MCP authenticates with Authorization header and no longer accepts URL credentials', async () => {
  const previous = {
    MCP_TOKEN: process.env.MCP_TOKEN,
    MCP_USERNAME: process.env.MCP_USERNAME,
    MCP_PASSWORD: process.env.MCP_PASSWORD,
    MCP_ALLOW: process.env.MCP_ALLOW,
    DATA_FILE: process.env.DATA_FILE,
  };
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'less-work-mcp-test-'));
  process.env.DATA_FILE = path.join(tempDir, 'app_db.json');
  const token = 'test-mcp-token-that-is-long-enough-32-chars';
  process.env.MCP_TOKEN = token;
  process.env.MCP_USERNAME = 'mcp_test';
  process.env.MCP_PASSWORD = 'McpTestPassword2026!';
  process.env.MCP_ALLOW = '';

  const app = express();
  registerMcp(app, 1);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;

  try {
    const denied = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer invalid-token' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    assert.equal(denied.status, 404);

    const accepted = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'initialize', params: {} }),
    });
    assert.equal(accepted.status, 200);
    const payload = await accepted.json() as { result?: { serverInfo?: { name?: string } } };
    assert.equal(payload.result?.serverInfo?.name, 'less-work');

    const legacyUrlCredential = await fetch(`${base}/mcp/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'initialize', params: {} }),
    });
    assert.equal(legacyUrlCredential.status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
