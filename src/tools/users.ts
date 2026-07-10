import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { DocsClient } from "../docsClient.js";

export function registerUserTools(server: FastMCP, client: DocsClient): void {
  server.addTool({
    name: "whoami",
    description: "Get the La Suite Docs account currently linked to this MCP server.",
    parameters: z.object({}),
    execute: async () => {
      const me = await client.me();
      return JSON.stringify(me, null, 2);
    },
  });

  server.addTool({
    name: "search_users",
    description:
      "Search La Suite Docs users by email (fuzzy match). Useful to find a user_id before sharing a document with them. Requires at least 5 characters.",
    parameters: z.object({
      query: z.string().min(5).describe("Email or partial email to search for (min 5 characters)"),
    }),
    execute: async (args) => {
      const results = await client.searchUsers(args.query);
      return JSON.stringify(results, null, 2);
    },
  });
}
