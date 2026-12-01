import type { CallOptions, Transport } from "../core/http.js";
import type { DocSearchHit, ProductDoc, SearchDocsParams, WorkspaceList } from "../core/workspaces-contract.js";

/** `/v1/workspaces`: which workspaces the credential can act on. */
export class Workspaces {
  constructor(private readonly transport: Transport) {}

  /**
   * The credential's workspaces, your role and modules in each, and whether calls need the client's `workspace`
   * (`requires_workspace_argument`, in snake_case as the API writes it).
   */
  async list(options: CallOptions = {}): Promise<WorkspaceList> {
    const answer = await this.transport.call("listWorkspaces", {}, options);
    // `active`, `requires_workspace_argument` and `credential` come next to `data`.
    const { active, requires_workspace_argument, credential } = answer.body as Omit<WorkspaceList, "workspaces">;
    return { active, requires_workspace_argument, credential, workspaces: answer.data };
  }
}

/** `/v1/docs`: Platica's product documentation, the same for every workspace. */
export class Docs {
  constructor(private readonly transport: Transport) {}

  /** Passages of the documentation that match `query` (1 to 200 characters), at most `limit`, the best first. */
  async search(query: string, params: SearchDocsParams = {}, options: CallOptions = {}): Promise<DocSearchHit[]> {
    return this.transport.data("searchDocs", { query: { q: query, limit: params.limit } }, options);
  }

  /** A page of the documentation by its `id`, from `offset`; read on from `nextOffset` until it is null. */
  async get(id: string, params: { offset?: number } = {}, options: CallOptions = {}): Promise<ProductDoc> {
    return this.transport.data("getDoc", { params: { id }, query: { offset: params.offset } }, options);
  }
}
