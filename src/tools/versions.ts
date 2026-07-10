import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { DocsClient } from "../docsClient.js";
import { contentToMarkdown } from "../content.js";

export function registerVersionTools(server: FastMCP, client: DocsClient): void {
  server.addTool({
    name: "list_document_versions",
    description: "List a document's version history (from object-storage version tracking).",
    parameters: z.object({
      id: z.string(),
      version_id: z.string().optional().describe("Pagination cursor from a previous call"),
      page_size: z.number().int().min(1).max(50).optional(),
    }),
    execute: async (args) => {
      const { id, ...params } = args;
      return JSON.stringify(await client.listVersions(id, params), null, 2);
    },
  });

  server.addTool({
    name: "get_document_version",
    description: "Retrieve a specific historical version of a document, with its body content decoded to Markdown.",
    parameters: z.object({
      id: z.string(),
      version_id: z.string(),
    }),
    execute: async (args) => {
      const version = await client.getVersion(args.id, args.version_id);
      const content = await client.getVersionContent(args.id, args.version_id);
      if (!content) return JSON.stringify(version, null, 2);
      const markdown = await contentToMarkdown(content);
      return JSON.stringify({ ...version, content_markdown: markdown }, null, 2);
    },
  });
}
