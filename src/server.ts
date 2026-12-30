import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ReadOnlyClient, type ClientDeps } from './client.js';
import { setupMessage, type ReaderConfig } from './config.js';
import { demoConfig } from './demo.js';
import { buildTools, TOOL_ANNOTATIONS, type ToolSpec } from './tools.js';

export const SERVER_NAME = 'pest-crm-reader';
export const SERVER_VERSION = '0.2.1';

const GUIDANCE = [
  'Money is in dollars. Dates are YYYY-MM-DD in the office\'s calendar.',
  'To answer about a customer, find them with find_customers first, then use their customerId.',
].join(' ');

function serve(instructions: string, tools: readonly ToolSpec[]): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions });
  for (const tool of tools) {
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
  return server;
}

/**
 * The server for settings that are missing or wrong. It starts, so the owner's assistant can say which box to fix
 * (an app may show little or nothing when a connector does not start). Every tool gives that message and reads nothing:
 * the client below exists only to list the tools, and its fetch refuses.
 */
export function buildSetupServer(problems: readonly string[]): McpServer {
  const message = setupMessage(problems);
  const idle = new ReadOnlyClient(demoConfig(), { fetch: () => Promise.reject(new Error('Not set up yet.')) });
  const tools = buildTools(idle).map((tool): ToolSpec => ({
    ...tool,
    run: () => Promise.resolve({ isError: true, content: [{ type: 'text', text: message }] }),
  }));
  return serve(`${message}\nTell the owner this when they ask for anything from FieldRoutes.`, tools);
}

export function buildServer(cfg: ReaderConfig, deps: Partial<ClientDeps> = {}): { server: McpServer; client: ReadOnlyClient } {
  const client = new ReadOnlyClient(cfg, deps);
  const instructions = cfg.subdomain === 'demo'
    ? 'Try-it mode. Tell the owner once that all data is made up. ' + GUIDANCE
    : [
      'Reads a pest control company\'s own FieldRoutes data with the company\'s own API key. It cannot change anything.',
      GUIDANCE,
      'Every tool call uses the company\'s daily API allowance, so ask for what is needed.',
    ].join(' ');
  return { server: serve(instructions, buildTools(client)), client };
}
