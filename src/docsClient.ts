import type { Config } from "./config.js";
import { getCookieHeader, getCsrfToken } from "./auth.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export class DocsApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
    message: string,
  ) {
    super(message);
    this.name = "DocsApiError";
  }
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface DocAbilities {
  [action: string]: boolean;
}

export interface DocumentSummary {
  id: string;
  title: string;
  creator?: unknown;
  created_at: string;
  updated_at: string;
  depth: number;
  excerpt: string;
  link_reach: string;
  link_role: string;
  is_favorite: boolean;
  nb_accesses_direct: number;
  nb_accesses_ancestors: number;
  user_roles: string[];
  abilities: DocAbilities;
}

export type DocumentDetail = DocumentSummary;

export interface DocsUser {
  id: string;
  email: string;
  full_name?: string;
  [key: string]: unknown;
}

export interface DocumentAccess {
  id: string;
  role: string;
  user?: DocsUser;
  team?: string;
  abilities: DocAbilities;
}

export interface DocumentInvitation {
  id: string;
  email: string;
  role: string;
  issuer?: DocsUser;
  is_expired: boolean;
}

export interface DocumentVersion {
  version_id: string;
  last_modified?: string;
  [key: string]: unknown;
}

/** Not the standard DRF paginated envelope — this instance uses S3-style version-cursor pagination. */
export interface DocumentVersionsPage {
  count: number;
  is_truncated: boolean;
  next_version_id_marker: string;
  versions: DocumentVersion[];
}

export interface DocumentTree {
  ancestors: DocumentSummary[];
  children: DocumentSummary[];
  [key: string]: unknown;
}

function friendlyMessage(status: number, body: unknown): string {
  const detail = typeof body === "object" && body !== null && "detail" in body ? String((body as { detail: unknown }).detail) : undefined;
  switch (status) {
    case 401:
      return "Not authenticated with La Suite Docs. Run `mcp-lasuite-docs login` again.";
    case 403:
      return detail ?? "You do not have permission to perform this action on this document.";
    case 404:
      return "Document (or resource) not found, or you don't have access to it.";
    case 429:
      return detail ?? "Rate limited by La Suite Docs. Try again shortly.";
    case 400:
      return `Validation error: ${JSON.stringify(body)}`;
    default:
      return detail ?? `La Suite Docs API error (${status}): ${JSON.stringify(body)}`;
  }
}

export class DocsClient {
  constructor(private readonly config: Config) {}

  private async request<T>(
    method: string,
    path: string,
    opts: { query?: Record<string, string | number | boolean | undefined>; json?: unknown } = {},
  ): Promise<T> {
    const cookieHeader = getCookieHeader(this.config);
    const isUnsafe = !SAFE_METHODS.has(method);
    const url = new URL(path, this.config.apiBaseUrl);
    if (opts.query) {
      for (const [key, value] of Object.entries(opts.query)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }
    }

    const res = await fetch(url, {
      method,
      headers: {
        Cookie: cookieHeader,
        ...(isUnsafe ? { "X-CSRFToken": getCsrfToken(this.config) ?? "" } : {}),
        ...(isUnsafe ? { Origin: this.config.docsBaseUrl, Referer: `${this.config.docsBaseUrl}/` } : {}),
        ...(opts.json !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
    });

    if (res.redirected && new URL(res.url).origin !== url.origin) {
      console.error(
        `Warning: request to ${url} was redirected cross-origin to ${res.url} — the Authorization header is dropped by fetch() on cross-origin redirects, which would explain a spurious 401.`,
      );
    }

    if (res.status === 204) {
      return undefined as T;
    }

    const text = await res.text();
    const body = text ? JSON.parse(text) : undefined;

    if (!res.ok) {
      const wwwAuthenticate = res.headers.get("www-authenticate");
      const message = friendlyMessage(res.status, body) + (wwwAuthenticate ? ` [WWW-Authenticate: ${wwwAuthenticate}]` : "");
      throw new DocsApiError(res.status, body, message);
    }
    return body as T;
  }

  /**
   * `documents/{id}/content/` and `documents/{id}/versions/{version_id}/content/`
   * return the raw base64 Yjs blob as `text/plain`, not JSON — this instance
   * doesn't embed `content` in the main document/version representation.
   */
  private async requestRawText(path: string): Promise<string> {
    const cookieHeader = getCookieHeader(this.config);
    const url = new URL(path, this.config.apiBaseUrl);
    const res = await fetch(url, { headers: { Cookie: cookieHeader } });
    const text = await res.text();
    if (!res.ok) {
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        /* not JSON; keep raw text as the error body */
      }
      throw new DocsApiError(res.status, body, friendlyMessage(res.status, body));
    }
    return text.trim();
  }

  async me(): Promise<DocsUser> {
    return this.request("GET", "users/me/");
  }

  async searchUsers(query: string): Promise<Paginated<DocsUser>> {
    return this.request("GET", "users/", { query: { q: query } });
  }

  async listDocuments(params: {
    title?: string;
    is_favorite?: boolean;
    is_creator_me?: boolean;
    ordering?: string;
    page?: number;
    page_size?: number;
  }): Promise<Paginated<DocumentSummary>> {
    return this.request("GET", "documents/", { query: params });
  }

  async getDocument(id: string): Promise<DocumentDetail> {
    return this.request("GET", `documents/${id}/`);
  }

  /** Returns undefined for a document with no body content yet. */
  async getDocumentContent(id: string): Promise<string | undefined> {
    const text = await this.requestRawText(`documents/${id}/content/`);
    return text || undefined;
  }

  async setDocumentContent(id: string, base64Content: string): Promise<void> {
    await this.request("PATCH", `documents/${id}/content/`, { json: { content: base64Content } });
  }

  async createDocument(body: { title: string; content?: string }): Promise<DocumentDetail> {
    const { content, ...rest } = body;
    const doc = await this.request<DocumentDetail>("POST", "documents/", { json: rest });
    if (content !== undefined) await this.setDocumentContent(doc.id, content);
    return doc;
  }

  async createChildDocument(parentId: string, body: { title: string; content?: string }): Promise<DocumentDetail> {
    const { content, ...rest } = body;
    const doc = await this.request<DocumentDetail>("POST", `documents/${parentId}/children/`, { json: rest });
    if (content !== undefined) await this.setDocumentContent(doc.id, content);
    return doc;
  }

  async updateDocument(id: string, body: { title?: string; content?: string }): Promise<DocumentDetail> {
    const { content, title } = body;
    if (content !== undefined) await this.setDocumentContent(id, content);
    return title !== undefined ? this.request("PATCH", `documents/${id}/`, { json: { title } }) : this.getDocument(id);
  }

  async deleteDocument(id: string): Promise<void> {
    await this.request("DELETE", `documents/${id}/`);
  }

  async restoreDocument(id: string): Promise<void> {
    await this.request("POST", `documents/${id}/restore/`);
  }

  async listTrash(): Promise<Paginated<DocumentSummary>> {
    return this.request("GET", "documents/trashbin/");
  }

  async listFavorites(): Promise<Paginated<DocumentSummary>> {
    return this.request("GET", "documents/favorite/");
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.request(favorite ? "POST" : "DELETE", `documents/${id}/favorite/`);
  }

  async getDocumentTree(id: string): Promise<DocumentTree> {
    return this.request("GET", `documents/${id}/tree/`);
  }

  async moveDocument(id: string, targetDocumentId: string, position?: string): Promise<void> {
    await this.request("POST", `documents/${id}/move/`, {
      json: { target_document_id: targetDocumentId, position: position ?? "last-child" },
    });
  }

  async setLinkSharing(id: string, linkReach: string, linkRole?: string): Promise<DocumentDetail> {
    return this.request("PUT", `documents/${id}/link-configuration/`, {
      json: { link_reach: linkReach, ...(linkRole ? { link_role: linkRole } : {}) },
    });
  }

  async listAccesses(id: string): Promise<Paginated<DocumentAccess>> {
    return this.request("GET", `documents/${id}/accesses/`);
  }

  async grantAccess(id: string, userId: string, role: string): Promise<DocumentAccess> {
    return this.request("POST", `documents/${id}/accesses/`, { json: { user_id: userId, role } });
  }

  async updateAccess(id: string, accessId: string, role: string): Promise<DocumentAccess> {
    return this.request("PATCH", `documents/${id}/accesses/${accessId}/`, { json: { role } });
  }

  async revokeAccess(id: string, accessId: string): Promise<void> {
    await this.request("DELETE", `documents/${id}/accesses/${accessId}/`);
  }

  async listInvitations(id: string): Promise<Paginated<DocumentInvitation>> {
    return this.request("GET", `documents/${id}/invitations/`);
  }

  async listVersions(id: string, params: { page_size?: number; version_id?: string } = {}): Promise<DocumentVersionsPage> {
    return this.request("GET", `documents/${id}/versions/`, { query: params });
  }

  async getVersion(id: string, versionId: string): Promise<DocumentVersion> {
    return this.request("GET", `documents/${id}/versions/${versionId}/`);
  }

  /**
   * Mirrors documents/{id}/content/ but for a historical version — unverified
   * against a real version (this instance's version history is only populated
   * via real-time collaborative edits, not plain REST writes). Returns
   * undefined rather than throwing if the nested route doesn't exist, so
   * get_document_version degrades to metadata-only instead of failing.
   */
  async getVersionContent(id: string, versionId: string): Promise<string | undefined> {
    try {
      const text = await this.requestRawText(`documents/${id}/versions/${versionId}/content/`);
      return text || undefined;
    } catch (err) {
      if (err instanceof DocsApiError && err.status === 404) return undefined;
      throw err;
    }
  }
}
