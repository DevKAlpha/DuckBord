/**
 * The catalog of DuckBord for AI agents, as MCP lists it: tools with their
 * JSON Schema, the instructions and the guides. The MCP server carries a copy
 * inside, so an agent gets its tools at once, without opening DuckBord. A test
 * keeps `catalog.json` equal to this.
 */
import { z } from 'zod';
import { GUIDES, INSTRUCTIONS, PROMPTS, TRACKING, type Guide, type Prompt } from './guides';
import { AGENT_TOOLS } from './tools';

/** Grows when an old MCP server could no longer understand the answers. */
export const CATALOG_FORMAT = 1;

interface CatalogTool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
  /** The MCP server answers it, or takes steps around it. */
  server: boolean;
}

export interface Catalog {
  format: number;
  instructions: string;
  /** More of them, for the projects that keep their board up to date. */
  tracking: string;
  tools: CatalogTool[];
  guides: Record<string, Guide>;
  prompts: Prompt[];
}

/** Where the board is. The server reads it and takes it out before calling. */
const PLACE = {
  type: 'string',
  enum: ['desktop', 'web'],
  description: 'The desktop app (default) or DuckBord open in the browser.',
};

export function agentCatalog(): Catalog {
  return {
    format: CATALOG_FORMAT,
    instructions: INSTRUCTIONS,
    tracking: TRACKING,
    guides: GUIDES,
    prompts: PROMPTS,
    tools: AGENT_TOOLS.map((tool) => {
      const schema = z.toJSONSchema(tool.input, { io: 'input' }) as Record<string, unknown>;
      delete schema.$schema;
      const properties = (schema.properties ?? {}) as Record<string, unknown>;
      const placed = tool.name !== 'duckbord_guide' && tool.name !== 'backups_list';
      return {
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: {
          ...schema,
          properties: placed ? { ...properties, place: PLACE } : properties,
        },
        annotations: {
          readOnlyHint: tool.reads ?? false,
          destructiveHint: tool.destroys ?? false,
          idempotentHint: tool.reads ?? false,
          openWorldHint: tool.world ?? false,
        },
        server: tool.server ?? false,
      };
    }),
  };
}
