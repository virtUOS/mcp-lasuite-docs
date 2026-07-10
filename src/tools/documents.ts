import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { DocsClient, DocumentDetail } from "../docsClient.js";
import { markdownToContent, contentToMarkdown } from "../content.js";

async function withDecodedContent(client: DocsClient, doc: DocumentDetail): Promise<Record<string, unknown>> {
  const content = await client.getDocumentContent(doc.id);
  if (!content) return { ...doc };
  const markdown = await contentToMarkdown(content);
  return { ...doc, content_markdown: markdown };
}

export function registerDocumentTools(server: FastMCP, client: DocsClient): void {
  server.addTool({
    name: "list_documents",
    description:
      "List documents visible to the current user (own, shared-with-them, or link-accessible). Does not include document body content — use get_document for that.",
    parameters: z.object({
      title: z.string().optional().describe("Filter by a case/accent-insensitive substring match on title"),
      is_favorite: z.boolean().optional().describe("Only favorited (true) or non-favorited (false) documents"),
      is_creator_me: z.boolean().optional().describe("Only documents created by (true) or not created by (false) the current user"),
      ordering: z
        .enum(["created_at", "-created_at", "updated_at", "-updated_at", "title", "-title"])
        .optional()
        .describe("Sort order, default -updated_at"),
      page: z.number().int().min(1).optional(),
      page_size: z.number().int().min(1).max(200).optional(),
    }),
    execute: async (args) => {
      const result = await client.listDocuments(args);
      return JSON.stringify(result, null, 2);
    },
  });

  server.addTool({
    name: "get_document",
    description: "Retrieve a document's metadata and body content (decoded to Markdown).",
    parameters: z.object({
      id: z.string().describe("Document UUID"),
    }),
    execute: async (args) => {
      const doc = await client.getDocument(args.id);
      return JSON.stringify(await withDecodedContent(client, doc), null, 2);
    },
  });

  server.addTool({
    name: "create_document",
    description:
      "Create a new document. The caller becomes its owner. Optionally provide Markdown content and/or a parent document to create it as a child (sub-document).",
    parameters: z.object({
      title: z.string().min(1).max(255),
      content_markdown: z.string().optional().describe("Initial body content, as Markdown"),
      parent_id: z.string().optional().describe("UUID of a parent document, to create this as a child/sub-document"),
    }),
    execute: async (args) => {
      const body: { title: string; content?: string } = { title: args.title };
      if (args.content_markdown !== undefined) {
        body.content = await markdownToContent(args.content_markdown);
      }
      const doc = args.parent_id ? await client.createChildDocument(args.parent_id, body) : await client.createDocument(body);
      return JSON.stringify(await withDecodedContent(client, doc), null, 2);
    },
  });

  server.addTool({
    name: "update_document",
    description: "Update a document's title and/or body content. Replaces the full body content when content_markdown is provided.",
    parameters: z.object({
      id: z.string(),
      title: z.string().min(1).max(255).optional(),
      content_markdown: z.string().optional(),
    }),
    execute: async (args) => {
      const body: { title?: string; content?: string } = {};
      if (args.title !== undefined) body.title = args.title;
      if (args.content_markdown !== undefined) body.content = await markdownToContent(args.content_markdown);
      const doc = await client.updateDocument(args.id, body);
      return JSON.stringify(await withDecodedContent(client, doc), null, 2);
    },
  });

  server.addTool({
    name: "delete_document",
    description: "Soft-delete a document (moves it to the trash bin; recoverable for a limited time).",
    parameters: z.object({ id: z.string() }),
    execute: async (args) => {
      await client.deleteDocument(args.id);
      return `Document ${args.id} moved to trash.`;
    },
  });

  server.addTool({
    name: "restore_document",
    description: "Restore a soft-deleted document from the trash bin.",
    parameters: z.object({ id: z.string() }),
    execute: async (args) => {
      await client.restoreDocument(args.id);
      return `Document ${args.id} restored.`;
    },
  });

  server.addTool({
    name: "list_trash",
    description: "List the current user's soft-deleted documents that are still recoverable.",
    parameters: z.object({}),
    execute: async () => JSON.stringify(await client.listTrash(), null, 2),
  });

  server.addTool({
    name: "list_favorites",
    description: "List documents the current user has marked as favorite.",
    parameters: z.object({}),
    execute: async () => JSON.stringify(await client.listFavorites(), null, 2),
  });

  server.addTool({
    name: "set_favorite",
    description: "Mark or unmark a document as favorite for the current user.",
    parameters: z.object({ id: z.string(), favorite: z.boolean() }),
    execute: async (args) => {
      await client.setFavorite(args.id, args.favorite);
      return `Document ${args.id} ${args.favorite ? "marked as" : "removed from"} favorites.`;
    },
  });

  server.addTool({
    name: "get_document_tree",
    description: "Get a document's ancestors and immediate children (breadcrumb/navigation view of the document tree).",
    parameters: z.object({ id: z.string() }),
    execute: async (args) => JSON.stringify(await client.getDocumentTree(args.id), null, 2),
  });

  server.addTool({
    name: "move_document",
    description: "Move a document to a new position in the document tree, relative to a target document.",
    parameters: z.object({
      id: z.string(),
      target_document_id: z.string(),
      position: z.enum(["first-child", "last-child", "left", "right"]).optional(),
    }),
    execute: async (args) => {
      await client.moveDocument(args.id, args.target_document_id, args.position);
      return `Document ${args.id} moved.`;
    },
  });
}
