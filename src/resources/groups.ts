import { NotFoundError, PlaticApiError, type ApiErrorDetails, type RequestInfo } from "../core/errors.js";
import { operations, type OperationId } from "../core/operations.js";

/*
 * The reads of clients and conversations answer grouped by workspace, without the envelope: `{ workspaces: [{ id,
 * name, <items> }] }`, one group for each workspace the credential covers (or only the ones with results), whatever
 * the client's `workspace`. These helpers turn such an answer into what the SDK returns: one list with the workspace on each item,
 * or the one item a `get` asked for. Internal.
 */

/** What a helper needs of the call to write an error. */
export interface Answered {
  operation: OperationId;
  /** The path that was sent, with its parameters. */
  path: string;
  status: number;
  attempts: number;
}

/** `UNEXPECTED_RESPONSE`: a 2xx answer that does not carry what the call returns. */
export function unexpected(at: Answered, message: string, details: ApiErrorDetails = {}): PlaticApiError {
  return new PlaticApiError(at.status, { code: "UNEXPECTED_RESPONSE", message: `${at.operation}: ${message}`, details }, info(at), new Headers());
}

/**
 * A `get` that the API answers 200 with nothing (`{ workspaces: [] }`) instead of 404: `NotFoundError` with
 * `code: "NOT_FOUND"` and the 200 the API sent as `status`.
 */
export function notFound(at: Answered, message: string): NotFoundError {
  return new NotFoundError(at.status, { code: "NOT_FOUND", message: `${at.operation}: ${message}`, details: {} }, info(at), new Headers());
}

/**
 * The groups of the answer, checked: an array of groups, each with an array under `key`. A group with `error` is a
 * workspace the API could not read, answered 200 with that group empty: thrown as `UNEXPECTED_RESPONSE` (the workspaces
 * in `details.workspaceIds`) instead of returning a list that looks complete.
 */
function groupsOf(data: unknown, key: string, at: Answered): Array<{ id: string; items: unknown[] }> {
  const workspaces = (data as { workspaces?: unknown } | null)?.workspaces;
  if (!Array.isArray(workspaces)) throw unexpected(at, `the answer has no ${key} by workspace`);
  const groups = workspaces.map((workspace: Record<string, unknown> | null) => {
    if (!workspace || typeof workspace.id !== "string" || !Array.isArray(workspace[key])) throw unexpected(at, `the answer has no ${key} by workspace`);
    return workspace as { id: string; error?: unknown } & Record<string, unknown>;
  });
  const failed = groups.filter((group) => Boolean(group.error));
  if (failed.length > 0) {
    const ids = failed.map((group) => group.id);
    const which = ids.length === 1 ? "workspace" : "workspaces";
    throw unexpected(at, `the ${key} of ${which} ${ids.join(", ")} could not be read (${String(failed[0]!.error)}); try again`, { workspaceIds: ids });
  }
  return groups.map((group) => ({ id: group.id, items: group[key] as unknown[] }));
}

/** Every item of every group, in order, each with the `workspaceId` of its group. */
export function joinWorkspaces<Item>(data: unknown, key: string, at: Answered): Array<Item & { workspaceId: string }> {
  return groupsOf(data, key, at).flatMap((group) => group.items.map((item) => ({ ...(item as Item), workspaceId: group.id })));
}

/**
 * The first item of the first group that has one, with its `workspaceId`. When there is none, `whenEmpty` makes the
 * error (by default `UNEXPECTED_RESPONSE`: the API answers 404 itself when there is nothing).
 */
export function firstOfWorkspaces<Item>(data: unknown, key: string, at: Answered, whenEmpty?: () => PlaticApiError): Item & { workspaceId: string } {
  const [first] = joinWorkspaces<Item>(data, key, at);
  if (!first) throw whenEmpty ? whenEmpty() : unexpected(at, `the answer has no ${key.replace(/s$/, "")}`);
  return first;
}

/** `nextPageToken` of a bare answer: a non-empty text, or null. */
export function tokenOf(data: unknown): string | null {
  const token = (data as { nextPageToken?: unknown } | null)?.nextPageToken;
  return typeof token === "string" && token !== "" ? token : null;
}

/** The path that was sent, for an error: the operation's path with its parameters, encoded. */
export function pathOf(operation: OperationId, params: Record<string, string> = {}): string {
  return operations[operation].path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(params[name] ?? ""));
}

function info(at: Answered): RequestInfo {
  return { operation: at.operation, method: operations[at.operation].method, path: at.path, attempts: at.attempts };
}
