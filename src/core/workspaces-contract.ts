/*
 * Types of `GET /v1/workspaces` and `/v1/docs`, written by hand from the API's route handlers: the routes have no
 * OpenAPI yet. The answers come in the envelope (`GET /v1/workspaces` with `active`, `requires_workspace_argument` and
 * `credential` next to `data`). Fields the API adds later reach you at runtime even when they are not typed here.
 */

/** A workspace the credential can act on. */
export interface Workspace {
  id: string;
  name: string;
  /** Your role in it; null when Platica has none recorded. */
  role: string | null;
  /** The modules you can use there, or `all`. */
  modules: string[] | "all";
}

/** `workspaces.list`: the workspaces of the credential, and which one calls act on. */
export interface WorkspaceList {
  /** The only workspace, when there is one; null when the credential covers several. */
  active: string | null;
  /** True when the credential covers several workspaces: pass `workspace` when you create the client. */
  requires_workspace_argument: boolean;
  credential: { type: "apiKey" | "oauth" | "internal" | (string & {}); scopes?: string[] };
  /** The `data` of the answer. */
  workspaces: Workspace[];
}

/** Options of `docs.search`. */
export interface SearchDocsParams {
  /** 1 to 8 (default 5). */
  limit?: number;
}

/** A passage of Platica's product documentation. */
export interface DocSearchHit {
  /** What `docs.get` takes. */
  id: string;
  name: string;
  topic: string;
  snippet: string;
  title: string;
  url: string | null;
  updatedAt: string | null;
  section: string | null;
  truncated: boolean;
}

/** `docs.get`: a page of the documentation, read in parts. */
export interface ProductDoc {
  id: string;
  name: string;
  topic: string;
  title: string;
  url: string | null;
  updatedAt: string | null;
  /** The text from `offset`. */
  content: string;
  truncated: boolean;
  offset: number;
  /** Pass it as `offset` to read on; null at the end. */
  nextOffset: number | null;
  totalCharacters: number;
}
