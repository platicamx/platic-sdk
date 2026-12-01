import type { CallOptions, Transport } from "../core/http.js";
import { paginate, type Page } from "../core/pagination.js";
import type {
  CommentModerationAction,
  CommentModerationResult,
  CommentThread,
  CommentThreadDetail,
  ListCommentThreadsParams,
  ListPostsParams,
  Post,
  PrivateReplyParams,
  PublishCommentParams,
  PublishedComment,
  ReplyToThreadParams,
  SendToAgentResult,
  SentPrivateReply,
  UpdateCommentThreadParams,
  UpdatePostParams,
} from "../core/posts-contract.js";

/**
 * `/v1/posts`: the Facebook and Instagram posts of the workspace's comments channels, their comment threads and who
 * answers them. A credential of several workspaces needs the client's `workspace`.
 *
 * Publishing, replying, replying privately, moderating and sending to the agent reach Meta or a person, so they are sent
 * once and never retried. The three that publish take a `clientToken` (a UUID): send the same one again after a timeout
 * or a lost answer and the API returns the first result (`replayed: true`) instead of publishing twice.
 */
export class Posts {
  /** The comment threads of a post. */
  readonly threads: PostThreads;
  /** Comments on a post: publish one, moderate one. */
  readonly comments: PostComments;

  constructor(private readonly transport: Transport) {
    this.threads = new PostThreads(transport);
    this.comments = new PostComments(transport);
  }

  /** One page of posts, newest first. */
  async list(params: ListPostsParams = {}, options: CallOptions = {}): Promise<Page<Post>> {
    const query = {
      limit: params.limit,
      pageToken: params.pageToken,
      channelId: params.channelId,
      platform: params.platform,
      startDate: params.startDate,
      endDate: params.endDate,
      sortDirection: params.sortDirection,
    };
    return this.transport.page("listPosts", { query }, options);
  }

  /** Every post, page after page. */
  iterate(params: Omit<ListPostsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<Post, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  async get(postId: string, options: CallOptions = {}): Promise<Post> {
    return this.transport.data("getPost", { params: { postId } }, options);
  }

  /** Pauses the agent on the post (`supervised`) or lets it answer (`automatic`), or changes which agent answers. */
  async update(postId: string, changes: UpdatePostParams, options: CallOptions = {}): Promise<Post> {
    return this.transport.data("updatePost", { params: { postId }, body: changes }, options);
  }
}

/** `/v1/posts/{postId}/threads`: a root comment and its replies. */
export class PostThreads {
  constructor(private readonly transport: Transport) {}

  /** One page of the post's threads, newest first. One filter at a time. */
  async list(postId: string, params: ListCommentThreadsParams = {}, options: CallOptions = {}): Promise<Page<CommentThread>> {
    const query = {
      limit: params.limit,
      pageToken: params.pageToken,
      sortBy: params.sortBy,
      sortDirection: params.sortDirection,
      status: params.status,
      needsReply: params.needsReply,
      operation: params.operation,
      owner: params.owner,
    };
    return this.transport.page("listCommentThreads", { params: { postId }, query }, options);
  }

  /** Every thread of the post, page after page. */
  iterate(postId: string, params: Omit<ListCommentThreadsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<CommentThread, void, undefined> {
    return paginate((pageToken) => this.list(postId, { ...params, pageToken }, options));
  }

  /** A thread with its comments, oldest first, up to 500 (`commentsTruncated`). */
  async get(postId: string, threadId: string, options: CallOptions = {}): Promise<CommentThreadDetail> {
    return this.transport.data("getCommentThread", { params: { postId, threadId } }, options);
  }

  /** Resolves or reopens the thread, changes who answers it (`null` follows the post) or who is in charge. */
  async update(postId: string, threadId: string, changes: UpdateCommentThreadParams, options: CallOptions = {}): Promise<CommentThreadDetail> {
    return this.transport.data("updateCommentThread", { params: { postId, threadId }, body: changes }, options);
  }

  /** Publishes a public reply in the thread, to the root or to `parentCommentId`. Sent once, never retried. */
  async reply(postId: string, threadId: string, params: ReplyToThreadParams, options: CallOptions = {}): Promise<PublishedComment> {
    return this.transport.data("replyToThread", { params: { postId, threadId }, body: params }, options);
  }

  /**
   * Answers the author of the root comment (or of `commentId`) by direct message, and optionally says so in public
   * (`publicNotice`). Sent once, never retried.
   */
  async privateReply(postId: string, threadId: string, params: PrivateReplyParams, options: CallOptions = {}): Promise<SentPrivateReply> {
    return this.transport.data("sendPrivateReply", { params: { postId, threadId }, body: params }, options);
  }

  /**
   * Hands what is pending in a supervised thread to the agent, which answers it; `dryRun: true` only says what would go.
   * `skipped` says why a thread did not go. Sent once, never retried.
   */
  async sendToAgent(postId: string, threadId: string, params: { dryRun?: boolean } = {}, options: CallOptions = {}): Promise<SendToAgentResult> {
    return this.transport.data("sendThreadToAgent", { params: { postId, threadId }, body: params }, options);
  }
}

/** Comments on a post. */
export class PostComments {
  constructor(private readonly transport: Transport) {}

  /**
   * Publishes a comment on the post as the page: text, an image by URL (Facebook only) or both. Sent once, never
   * retried.
   */
  async publish(postId: string, params: PublishCommentParams, options: CallOptions = {}): Promise<PublishedComment> {
    return this.transport.data("publishComment", { params: { postId }, body: params }, options);
  }

  /**
   * Hides, shows, deletes or marks a comment as spam (and back) at Meta and in Platica; `contact` says whether its
   * author was blocked or unblocked with it. Sent once, never retried.
   */
  async moderate(postId: string, commentId: string, action: CommentModerationAction, options: CallOptions = {}): Promise<CommentModerationResult> {
    return this.transport.data("moderateComment", { params: { postId, commentId }, body: { action } }, options);
  }
}
