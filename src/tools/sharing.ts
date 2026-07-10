import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { DocsClient } from "../docsClient.js";

const ROLES = ["reader", "editor", "administrator", "owner"] as const;
const LINK_ROLES = ["reader", "editor"] as const;
const LINK_REACHES = ["restricted", "authenticated", "public"] as const;

export function registerSharingTools(server: FastMCP, client: DocsClient): void {
  server.addTool({
    name: "get_document_sharing",
    description:
      "Get a document's sharing configuration: link-sharing settings (link_reach/link_role), direct user/team accesses, and pending email invitations.",
    parameters: z.object({ id: z.string() }),
    execute: async (args) => {
      const [doc, accesses, invitations] = await Promise.all([
        client.getDocument(args.id),
        client.listAccesses(args.id),
        client.listInvitations(args.id),
      ]);
      return JSON.stringify(
        {
          id: doc.id,
          title: doc.title,
          link_reach: doc.link_reach,
          link_role: doc.link_role,
          accesses: accesses.results,
          invitations: invitations.results,
        },
        null,
        2,
      );
    },
  });

  server.addTool({
    name: "set_link_sharing",
    description:
      "Configure link sharing for a document: who can access it via its link (restricted/authenticated/public) and what they can do (reader/editor).",
    parameters: z.object({
      id: z.string(),
      link_reach: z.enum(LINK_REACHES),
      link_role: z.enum(LINK_ROLES).optional(),
    }),
    execute: async (args) => {
      const doc = await client.setLinkSharing(args.id, args.link_reach, args.link_role);
      return JSON.stringify({ id: doc.id, link_reach: doc.link_reach, link_role: doc.link_role }, null, 2);
    },
  });

  server.addTool({
    name: "share_document",
    description:
      "Grant a specific user direct access to a document with a given role. Use search_users first to find their user_id.",
    parameters: z.object({
      id: z.string(),
      user_id: z.string(),
      role: z.enum(ROLES),
    }),
    execute: async (args) => {
      const access = await client.grantAccess(args.id, args.user_id, args.role);
      return JSON.stringify(access, null, 2);
    },
  });

  server.addTool({
    name: "update_document_access",
    description: "Change the role of an existing direct access grant on a document.",
    parameters: z.object({
      id: z.string(),
      access_id: z.string(),
      role: z.enum(ROLES),
    }),
    execute: async (args) => {
      const access = await client.updateAccess(args.id, args.access_id, args.role);
      return JSON.stringify(access, null, 2);
    },
  });

  server.addTool({
    name: "revoke_document_access",
    description: "Revoke a user's or team's direct access grant on a document.",
    parameters: z.object({
      id: z.string(),
      access_id: z.string(),
    }),
    execute: async (args) => {
      await client.revokeAccess(args.id, args.access_id);
      return `Access ${args.access_id} revoked from document ${args.id}.`;
    },
  });
}
