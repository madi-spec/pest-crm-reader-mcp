import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ReadOnlyClient, type ClientDeps } from './client.js';
import type { ReaderConfig } from './config.js';
import { buildTools, TOOL_ANNOTATIONS } from './tools.js';

export const SERVER_NAME = 'pest-crm-reader';
export const SERVER_VERSION = '0.2.0';

const GUIDANCE = [
  'Money is in dollars. Dates are YYYY-MM-DD in the office\'s calendar.',
  'To answer about a customer, find them with find_customers first, then use their customerId.',
].join(' ');

export function buildServer(cfg: ReaderConfig, deps: Partial<ClientDeps> = {}): { server: McpServer; client: ReadOnlyClient } {
  const client = new ReadOnlyClient(cfg, deps);
  const instructions = cfg.subdomain === 'demo'
    ? 'Try-it mode. Tell the owner once that all data is made up. ' + GUIDANCE
    : [
      'Reads a pest control company\'s own FieldRoutes data with the company\'s own API key. It cannot change anything.',
      GUIDANCE,
      'Every tool call uses the company\'s daily API allowance, so ask for what is needed.',
    ].join(' ');
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions });
  for (const tool of buildTools(client)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { title: tool.title, ...TOOL_ANNOTATIONS },
      },
      async (args: Record<string, unknown>) => tool.run(args),
    );
  }
  return { server, client };
}
