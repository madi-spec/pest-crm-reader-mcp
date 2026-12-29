#!/usr/bin/env node
// Starts an unpacked pest-crm-reader.mcpb the way Claude Desktop does, in try-it mode, and asks it for a customer.
// Usage: node scripts/check-bundle.mjs <unpacked folder> [--offline]
//   --offline  also stop when this process has a network, so a pass shows that the file needs none.
// The server runs from the unpacked folder with its own packages; only this check uses the packages of the repository.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const [folder, mode] = process.argv.slice(2);
if (!folder || (mode !== undefined && mode !== '--offline')) {
  console.error('Usage: node scripts/check-bundle.mjs <unpacked folder> [--offline]');
  process.exit(2);
}
if (mode === '--offline') {
  const outside = Object.entries(networkInterfaces()).filter(([, all]) => all?.some((a) => !a.internal));
  assert.deepEqual(outside.map(([name]) => name), [], 'This process has a network. Run it without one.');
}

const root = resolve(folder);
const json = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
const manifest = json('manifest.json');
assert.equal(json('package.json').version, manifest.version, 'package.json and manifest.json name different versions');

// What somebody types to try it: "demo" as the subdomain, nothing else.
const typed = { subdomain: 'demo' };
const fill = (text) =>
  text.replaceAll('${__dirname}', root).replace(/\$\{user_config\.(\w+)\}/g, (_, name) => {
    assert.ok(
      name in typed || manifest.user_config[name]?.required === false,
      `${name} must be filled in, so demo alone cannot start it`,
    );
    return typed[name] ?? '';
  });
const { command, args, env } = manifest.server.mcp_config;
const transport = new StdioClientTransport({
  command,
  args: args.map(fill),
  env: Object.fromEntries(Object.entries(env).map(([name, value]) => [name, fill(value)])),
  cwd: tmpdir(),
});
const client = new Client({ name: 'check-bundle', version: '0.0.0' });
const options = { timeout: 20_000 };
try {
  await client.connect(transport, options);
  assert.equal(client.getServerVersion()?.version, manifest.version, 'the server says another version than the manifest');

  const names = (await client.listTools(undefined, options)).tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, manifest.tools.map((tool) => tool.name).sort(), 'the server has other tools than the manifest lists');

  const reply = await client.callTool({ name: 'find_customers', arguments: { name: 'garcia' } }, undefined, options);
  assert.notEqual(reply.isError, true, 'the search failed');
  const [, ...lines] = reply.content[0].text.split('\n');
  const found = JSON.parse(lines.join('\n')).map((customer) => customer.name).sort();
  assert.deepEqual(found, ['Kiri Garcia', 'Lumi Garcia', 'Nori Garcia'], 'the search found somebody else');

  const where = mode ? ' with no network' : '';
  console.log(`Version ${manifest.version} runs${where}: ${names.length} tools, and "garcia" finds ${found.join(', ')}.`);
} finally {
  await client.close();
}
