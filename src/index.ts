#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { demoFetch } from './demo.js';
import { loadConfig } from './config.js';
import { buildServer, SERVER_NAME, SERVER_VERSION } from './server.js';

// stdout carries the MCP protocol only; everything for people goes to stderr.
async function main(): Promise<void> {
  const cfg = loadConfig(process.env);
  if (!cfg.ok) {
    process.stderr.write(`${SERVER_NAME}: cannot start.\n${cfg.error.map((p) => `  - ${p}`).join('\n')}\n`);
    process.exit(2);
  }
  const demo = cfg.value.subdomain === 'demo';
  const { server } = buildServer(cfg.value, demo ? { fetch: demoFetch } : {});
  await server.connect(new StdioServerTransport());
  if (demo) {
    process.stderr.write(`${SERVER_NAME} ${SERVER_VERSION}: try-it mode, read-only, made-up data, nothing leaves this computer.\n`);
    return;
  }
  process.stderr.write(
    `${SERVER_NAME} ${SERVER_VERSION}: read-only, ${cfg.value.subdomain}.pestroutes.com, at most ${cfg.value.maxRequests} requests this run, one every ${cfg.value.minIntervalMs} ms or slower.\n`,
  );
}

main().catch((e: unknown) => {
  process.stderr.write(`${SERVER_NAME}: stopped: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
