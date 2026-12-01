import type { CallOptions, Transport } from "../core/http.js";
import { PlaticUsageError } from "../core/errors.js";
import { paginate, type Page } from "../core/pagination.js";
import type {
  AcceptCaseCommand,
  AcceptCaseResult,
  AddCaseNoteCommand,
  AddCaseNoteResult,
  Case,
  CaseDetail,
  CaseEvent,
  CasePriority,
  CaseStatus,
  CloseCaseCommand,
  CloseCaseResult,
  OpenCaseCommand,
  OpenCaseResult,
  UpdateCaseCommand,
  UpdateCaseResult,
} from "../core/support-contract.js";

const nothingIn = (changes: object) => Object.values(changes).every((value) => value === undefined);

/** Filters and page of `cases.list`. `limit` is 1 to 100 (default 20). */
export interface ListCasesParams {
  status?: CaseStatus;
  /** Only the cases of this escalation. */
  escalationId?: string;
  contactId?: string;
  conversationId?: string;
  /** In comments: only the cases of this comment thread (its root comment), the `threadId` of `posts.threads`. */
  threadId?: string;
  /** A user id or a member's email. */
  assigneeId?: string;
  priority?: CasePriority;
  limit?: number;
  /** `nextPageToken` of the previous page, with the same filters. */
  pageToken?: string;
}

/**
 * `/v1/cases`: each time a conversation was escalated to a person ("caso"), with an escalation of the library
 * (`escalationId`). It belongs to the contact and is tied to the conversation (or comment thread) where it was opened.
 * `open` → `closed`, never reopened; taken is `acceptedBy`. Expected outcomes (`duplicate_open`, `missing_fields`,
 * `manual_not_allowed`, `unchanged`, `already_accepted`, `already_closed`) are values in `result`, not errors.
 */
export class Cases {
  constructor(private readonly transport: Transport) {}

  /** One page of cases, newest first. */
  async list(params: ListCasesParams = {}, options: CallOptions = {}): Promise<Page<Case>> {
    const { status, escalationId, contactId, conversationId, threadId, assigneeId, priority, limit, pageToken } = params;
    return this.transport.page("listCases", { query: { status, escalationId, contactId, conversationId, threadId, assigneeId, priority, limit, pageToken } }, options);
  }

  /** Every case that matches, page after page. */
  iterate(params: Omit<ListCasesParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<Case, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /**
   * Opens a case on a conversation (`threadId` for a comment thread) with an escalation (`escalationId`). Fields linked
   * to the contact's custom fields are filled from the contact first. A retry after a lost answer gives back the first
   * result (`replayed: true`). `result` is `opened`, or one of `duplicate_open` (the contact already has one of that
   * escalation open: `caseId` and `conversationId` say which and where), `missing_fields` and `manual_not_allowed`
   * (the escalation has `allowManual: false`), where nothing was opened. `escalation_not_linked` only answers an agent
   * escalating, never this method.
   */
  async create(body: OpenCaseCommand, options: CallOptions = {}): Promise<OpenCaseResult> {
    return this.transport.data("openCase", { body }, options);
  }

  /** A case with its log (`events`). */
  async get(caseId: string, options: CallOptions = {}): Promise<CaseDetail> {
    return this.transport.data("getCase", { params: { caseId } }, options);
  }

  /**
   * Changes priority, assignees (user ids or members' emails; the whole list), fields (`null` removes one) or the
   * summary. `unchanged` when it already was so. A closed one is `ConflictError` `CASE_CLOSED`.
   */
  async update(caseId: string, changes: UpdateCaseCommand, options: CallOptions = {}): Promise<UpdateCaseResult> {
    if (nothingIn(changes)) throw new PlaticUsageError("updateCase needs at least one change");
    return this.transport.data("updateCase", { params: { caseId }, body: changes }, options);
  }

  /**
   * Takes the case: it is assigned to `userId` (required with an API key; a user id or a member's email) and the
   * conversation becomes `supervised`: a person handles it. With `notifyCustomer` the answer says so, and you send the
   * notice through the conversation: the API never writes to the customer. Taken already by the same person:
   * `already_accepted`, with `notifyCustomer: false`, which is also what a retry after a lost answer gets.
   */
  async accept(caseId: string, params: AcceptCaseCommand = {}, options: CallOptions = {}): Promise<AcceptCaseResult> {
    return this.transport.data("acceptCase", { params: { caseId }, body: params }, options);
  }

  /**
   * Closes it as `resolved`, `discarded` (declining it, "declinar" in Platica) or `unresolved` (these two need a
   * `note`). With `returnToAgent`, when it was the last open one of a conversation a person was handling, the agent
   * replies again from the customer's next message. A decline that hands a direct-message conversation back to the
   * agent (`conversation.operation` becomes `automatic`) also tells the agent to carry on right away, as the inbox
   * does. Closed already: `already_closed`.
   */
  async close(caseId: string, params: CloseCaseCommand, options: CallOptions = {}): Promise<CloseCaseResult> {
    return this.transport.data("closeCase", { params: { caseId }, body: params }, options);
  }

  /**
   * Adds a note to its log. Sent once: a retry could add it twice. `viaConversationId` is the conversation the note
   * came through when it is not the case's own (the contact wrote on another channel): it is kept in the case's
   * `relatedConversationIds`. It has to be a direct-message conversation of the case's own contact; anything else is
   * `InvalidRequestError` `INVALID_REQUEST` with `issues[0].path` `["viaConversationId"]`, and the note is not added.
   */
  async addNote(caseId: string, params: AddCaseNoteCommand, options: CallOptions = {}): Promise<AddCaseNoteResult> {
    const body = { text: params.text, ...(params.viaConversationId ? { viaConversationId: params.viaConversationId } : {}) };
    return this.transport.data("addCaseNote", { params: { caseId }, body }, options);
  }

  /** Its log: who opened, assigned, took, changed, noted, warned and closed it, and when. */
  async listEvents(caseId: string, options: CallOptions = {}): Promise<CaseEvent[]> {
    return this.transport.data("listCaseEvents", { params: { caseId } }, options);
  }
}
