import { positive, type CallOptions, type Transport } from "../core/http.js";
import { FileJobTimeoutError, PlaticUploadError, PlaticUsageError, type RequestInfo } from "../core/errors.js";
import { paginate, type Page } from "../core/pagination.js";
import type {
  AgentFile,
  FileAccepted,
  FileAttachment,
  FileDeletion,
  FileJob,
  FileKind,
  FileLink,
  FileLinkState,
  FileMetadataSuggestion,
  FileRefreshInput,
  FileUploadSession,
  LibraryFile,
} from "../core/files-contract.js";

/** Up to this many bytes a file goes inline in the create, as base64; a bigger one goes through an upload session. */
export const FILE_INLINE_MAX_BYTES = 1_048_576;
/** The largest text source the library takes (1 MiB in UTF-8). */
export const FILE_TEXT_MAX_BYTES = 1_048_576;
/** The largest file the library takes (50 MiB). */
export const FILE_UPLOAD_MAX_BYTES = 52_428_800;

/** Filters and page of the library. `limit` is 1 to 200 (default 50). */
export interface ListFilesParams {
  limit?: number;
  pageToken?: string;
  kind?: FileKind;
  lifecycle?: "available" | "deleting";
}

export type FileInclude = "content" | "download" | "affectedAgents";

/** What to add to a file. A `downloadTarget` adds `download`; `original` and `candidate` need `uploadId` and `acknowledgeUnreviewed`. */
export interface GetFileParams {
  include?: readonly FileInclude[];
  affectedLimit?: number;
  affectedPageToken?: string;
  downloadTarget?: "current" | "original" | "candidate";
  /** Only with an unreviewed download (`original` or `candidate`). */
  uploadId?: string;
  /** You accept a link to bytes nobody reviewed. Only with `original` or `candidate`. */
  acknowledgeUnreviewed?: boolean;
}

interface NewFileMetadata {
  /** Without it the engine names the file from its content once it is ready. */
  title?: string;
  /** Without it (or empty) the engine writes one from the content. */
  description?: string;
  /** Create it attached to this agent. Through the API the link activates when the file is ready. */
  attachment?: FileAttachment;
}

export interface CreateTextParams extends NewFileMetadata {
  /** Markdown or plain text, up to 1 MiB. */
  text: string;
}

export interface CreateUrlParams extends NewFileMetadata {
  /** A public http(s) page. */
  url: string;
  /** Read the page again every `intervalHours` (6, 12, 24, 48, 72, 168, 336 or 720). */
  refresh?: FileRefreshInput;
}

/** The bytes of a file. Node's `Buffer` is a `Uint8Array`. */
export type FileBytes = Uint8Array | ArrayBuffer | Blob;

export interface CreateFileParams extends NewFileMetadata {
  /** Up to 50 MiB. Up to 1 MiB goes inline; bigger, through an upload session. */
  data: FileBytes;
  /** With a supported extension (pdf, docx, xlsx, pptx, csv, md, txt, html, png, jpg, …). */
  fileName: string;
  /** Lowercase `type/subtype`. Default: the Blob's type, else from the extension, else `application/octet-stream`. */
  contentType?: string;
}

/** Options of a call that may upload a large file. */
export interface FileUploadOptions extends CallOptions {
  /** Time limit of each `PUT` of the bytes to the upload session, in milliseconds. Default 600 000. */
  uploadTimeoutMs?: number;
}

/** At least one field. */
export interface UpdateFileParams {
  title?: string;
  description?: string;
  /** Only for `kind: "url"`; null stops refreshing. */
  refresh?: FileRefreshInput;
}

/** New content for a file; may rename it in the same change. A file over 1 MiB goes through an upload session. */
export type ReplaceFileSource = ({ type: "text"; text: string } | { type: "url"; url: string } | { type: "file"; data: FileBytes; fileName: string; contentType?: string }) & {
  title?: string;
  description?: string;
};

export interface DeleteFileOptions extends CallOptions {
  /**
   * From `get(fileId, { include: ["affectedAgents"] })`: it confirms exactly the agents that use the file. Without
   * it the SDK reads it right before deleting.
   */
  confirmationToken?: string;
}

export interface WaitForJobOptions {
  /** Wait between reads, in milliseconds. Default 2 000. */
  intervalMs?: number;
  /** Give up after this long, in milliseconds, with `FileJobTimeoutError`. Default 600 000. */
  timeoutMs?: number;
  /** Stops waiting with `PlaticAbortError`. */
  signal?: AbortSignal;
  /** Retries of each read. */
  maxRetries?: number;
}

export interface ListAgentFilesParams {
  limit?: number;
  pageToken?: string;
  state?: FileLinkState;
  /** Only the link to this file. */
  fileId?: string;
}

export interface ConnectFileParams {
  /** Default `active`. A file without content yet is `FILE_NOT_READY`. */
  state?: FileLinkState;
}

/** When this agent starts or stops using the file. A `Date` or a UTC string with milliseconds; null clears one, left out keeps it. */
export interface FileScheduleParams {
  activateAt?: string | Date | null;
  pauseAt?: string | Date | null;
}

const UPLOAD_TIMEOUT_MS = 600_000;
const INCLUDE_ORDER: readonly FileInclude[] = ["content", "download", "affectedAgents"];
const MEDIA_TYPES: Readonly<Record<string, string>> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  rtf: "application/rtf",
  html: "text/html",
  htm: "text/html",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  webp: "image/webp",
};

type AcceptedBody = { data: FileAccepted; upload?: FileUploadSession | null };

const enc = encodeURIComponent;

/**
 * `/v1/files`: the workspace's library. A file is processed once and any number of agents use it (`agents.files`);
 * a change to a file reaches all of them. Files and links are live, outside agent versions.
 */
export class Files {
  constructor(private readonly transport: Transport) {}

  /** One page of the library. */
  async list(params: ListFilesParams = {}, options: CallOptions = {}): Promise<Page<LibraryFile>> {
    const query = { limit: params.limit, pageToken: params.pageToken, kind: params.kind, lifecycle: params.lifecycle };
    return this.transport.page("listFiles", { query }, options);
  }

  /** Every file of the library, page after page. */
  iterate(params: Omit<ListFilesParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<LibraryFile, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /** A file, optionally with its processed `content`, a `download` link or the `affectedAgents` (and the `confirmationToken` to delete it). */
  async get(fileId: string, params: GetFileParams = {}, options: CallOptions = {}): Promise<LibraryFile> {
    const include = new Set(params.include ?? []);
    if (params.downloadTarget !== undefined) include.add("download");
    if (params.affectedLimit !== undefined || params.affectedPageToken !== undefined) include.add("affectedAgents");
    const query = {
      include: INCLUDE_ORDER.filter((name) => include.has(name)).join(",") || undefined,
      affectedLimit: params.affectedLimit,
      affectedPageToken: params.affectedPageToken,
      downloadTarget: params.downloadTarget,
      uploadId: params.uploadId,
      acknowledgeUnreviewed: params.acknowledgeUnreviewed ? "true" : undefined,
    };
    return this.transport.data("getFile", { params: { fileId }, query }, options);
  }

  /** Adds text (up to 1 MiB). HTTP 202: wait for `uploadId` with `waitForJob`. */
  async createText(params: CreateTextParams, options: CallOptions = {}): Promise<FileAccepted> {
    const { text, title, description, attachment } = params;
    assertValidText(text);
    return this.transport.data("createFile", { body: { type: "text", text, title, description, attachment } }, options);
  }

  /** Adds a web page; with `refresh` the library reads it again on that interval. HTTP 202: wait for `uploadId`. */
  async createUrl(params: CreateUrlParams, options: CallOptions = {}): Promise<FileAccepted> {
    const { url, title, description, attachment, refresh } = params;
    return this.transport.data("createFile", { body: { type: "url", url, title, description, attachment, refresh } }, options);
  }

  /**
   * Adds a file of up to 50 MiB. Up to 1 MiB goes inline (base64) in `POST /v1/files`. A bigger one opens an upload
   * session (`POST /v1/files/upload`) and `PUT`s the bytes to it; if that `PUT` fails transiently, the SDK asks for
   * a fresh session of the same file. HTTP 202: wait for `uploadId`.
   */
  async createFile(params: CreateFileParams, options: FileUploadOptions = {}): Promise<FileAccepted> {
    const { data, fileName, title, description, attachment } = params;
    const bytes = await bytesOf(data);
    const contentType = normalizeContentType(params.contentType) ?? contentTypeOf(data, fileName);
    const call = callOf(options);
    if (bytes.byteLength <= FILE_INLINE_MAX_BYTES) {
      const body = { type: "file" as const, fileName, contentType, contentBase64: base64(bytes), title, description, attachment };
      return this.transport.data("createFile", { body }, call);
    }
    const body = { fileName, contentType, byteSize: bytes.byteLength, title, description, attachment };
    return this.upload("createUpload", bytes, contentType, options, async (key) => {
      return (await this.transport.call("createUpload", { body, key }, call)).body as AcceptedBody;
    });
  }

  /** Renames a file, changes its description or its `refresh`. Reaches every agent that uses it. */
  async update(fileId: string, changes: UpdateFileParams, options: CallOptions = {}): Promise<LibraryFile> {
    if (changes.title === undefined && changes.description === undefined && changes.refresh === undefined) {
      throw new PlaticUsageError("update needs at least one of title, description or refresh");
    }
    const body = { title: changes.title, description: changes.description, refresh: changes.refresh };
    return (await this.transport.data("patchFile", { params: { fileId }, body }, options)) as LibraryFile;
  }

  /**
   * Replaces a file's content (and optionally renames it). The current content keeps serving until the new one is
   * ready; a failure keeps it. HTTP 202: wait for `uploadId`. A file over 1 MiB goes through an upload session.
   */
  async replace(fileId: string, source: ReplaceFileSource, options: FileUploadOptions = {}): Promise<FileAccepted> {
    const { title, description } = source;
    let bytes: Uint8Array | null = null;
    let contentType = "";
    let replacement;
    if (source.type === "file") {
      bytes = await bytesOf(source.data);
      contentType = normalizeContentType(source.contentType) ?? contentTypeOf(source.data, source.fileName);
      replacement =
        bytes.byteLength <= FILE_INLINE_MAX_BYTES
          ? { type: "file" as const, fileName: source.fileName, contentType, contentBase64: base64(bytes) }
          : { type: "upload" as const, fileName: source.fileName, contentType, byteSize: bytes.byteLength };
    } else if (source.type === "text") {
      assertValidText(source.text);
      replacement = { type: "text" as const, text: source.text };
    } else {
      replacement = { type: "url" as const, url: source.url };
    }
    const call = callOf(options);
    // A replacement is always accepted work (202), never the renamed file.
    const send = async (key?: string): Promise<AcceptedBody> =>
      (await this.transport.call("patchFile", { params: { fileId }, body: { title, description, replacement }, key }, call)).body as AcceptedBody;
    if (bytes && replacement.type === "upload") return this.upload("patchFile", bytes, contentType, options, send);
    return (await send()).data;
  }

  /**
   * Reads the web page again (`kind: "url"`), or re-parses the stored original; also retries a failed file.
   * HTTP 202: a new job, `uploadId`. `FILE_JOB_IN_PROGRESS` while another job runs, `SOURCE_UNAVAILABLE` when there
   * is nothing to read again.
   */
  async reprocess(fileId: string, options: CallOptions = {}): Promise<FileAccepted> {
    return this.transport.data("reprocessFile", { params: { fileId }, body: {} }, options);
  }

  /** A title and description written from the content. Saves nothing (`update` saves them); sent once, since each call is a model call. */
  async suggestMetadata(fileId: string, params: { fields?: Array<"title" | "description"> } = {}, options: CallOptions = {}): Promise<FileMetadataSuggestion> {
    const body = params.fields ? { fields: params.fields } : {};
    return this.transport.data("suggestMetadata", { params: { fileId }, body }, options);
  }

  /**
   * Deletes a file from the library and from every agent that uses it. Without `confirmationToken` the SDK reads the
   * file with `include=affectedAgents` right before deleting: the token confirms exactly the agents that use it now.
   * A file already being deleted returns its deletion without a new call. Null when the deletion had already
   * finished (HTTP 204).
   */
  async delete(fileId: string, options: DeleteFileOptions = {}): Promise<FileDeletion | null> {
    let confirmationToken = options.confirmationToken;
    const call = callOf(options);
    if (confirmationToken === undefined) {
      const file = await this.get(fileId, { include: ["affectedAgents"] }, call);
      if (file.lifecycle === "deleting" && file.deletion) return { fileId, lifecycle: "deleting", operationId: file.deletion.operationId };
      const issued = file.affectedAgents?.confirmationToken;
      if (!issued) throw new PlaticUsageError(`files.delete: the API issued no confirmation token for ${fileId}: more agents use it than one deletion may confirm`);
      confirmationToken = issued;
    }
    return this.transport.data("deleteFile", { params: { fileId }, body: { confirmationToken } }, call);
  }

  /** The state of one processing job. */
  async job(fileId: string, uploadId: string, options: CallOptions = {}): Promise<FileJob> {
    return this.transport.data("getFileJob", { params: { fileId, uploadId } }, options);
  }

  /**
   * Reads the job every `intervalMs` until it is `terminal` (`ready` or `failed`) and returns it; a failed job is
   * returned, not thrown (`job.error`). After `timeoutMs`, `FileJobTimeoutError` with the last state.
   */
  async waitForJob(fileId: string, uploadId: string, options: WaitForJobOptions = {}): Promise<FileJob> {
    return waitForJob(this.transport, (call) => this.job(fileId, uploadId, call), "getFileJob", `/v1/files/${enc(fileId)}/jobs/${enc(uploadId)}`, fileId, uploadId, options);
  }

  /** Opens the session (create or replace, the same retry key every time), then `PUT`s the bytes; a transient failure opens a fresh one. */
  private async upload(
    operation: "createUpload" | "patchFile",
    bytes: Uint8Array,
    contentType: string,
    options: FileUploadOptions,
    open: (key: string) => Promise<AcceptedBody>,
  ): Promise<FileAccepted> {
    const key = this.transport.newKey();
    const maxRetries = this.transport.retriesOf(options);
    const timeoutMs = options.uploadTimeoutMs ?? UPLOAD_TIMEOUT_MS;
    for (let attempt = 1; ; attempt += 1) {
      const answer = await open(key);
      // No session: the library already has these bytes (a repeated call), or the session expired (the job fails
      // with UPLOAD_EXPIRED). `waitForJob` tells which.
      if (!answer.upload) return answer.data;
      const info: RequestInfo = { operation, method: "PUT", path: "(upload session)", attempts: attempt };
      const result = await this.transport.putBytes(answer.upload.sessionUri, bytes, contentType, timeoutMs, options.signal, info);
      if (result.ok) return answer.data;
      if (result.retryable && attempt <= maxRetries) {
        await this.transport.wait(this.transport.backoff(attempt), options.signal, info);
        continue;
      }
      const why = result.status === null ? (result.timedOut ? `no answer within ${timeoutMs} ms` : "the request failed") : `storage answered ${result.status}`;
      throw new PlaticUploadError(
        `${operation}: the bytes of ${answer.data.fileId} did not reach the upload session (${why}, ${attempt} attempt${attempt > 1 ? "s" : ""})`,
        result.status,
        answer.data.fileId,
        answer.data.uploadId,
        info,
        { cause: result.cause },
      );
    }
  }
}

/** `/v1/agents/{agentId}/files`: the library files an agent uses, and their links (active, paused or scheduled). */
export class AgentFiles {
  constructor(private readonly transport: Transport) {}

  /** One page of the files this agent uses, each with its link. */
  async list(agentId: string, params: ListAgentFilesParams = {}, options: CallOptions = {}): Promise<Page<AgentFile>> {
    const query = { limit: params.limit, pageToken: params.pageToken, state: params.state, fileId: params.fileId };
    return this.transport.page("listAgentFiles", { params: { agentId }, query }, options);
  }

  /** Every file this agent uses, page after page. */
  iterate(agentId: string, params: Omit<ListAgentFilesParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<AgentFile, void, undefined> {
    return paginate((pageToken) => this.list(agentId, { ...params, pageToken }, options));
  }

  /**
   * Connects a ready library file to the agent. A new link starts active; connecting it again returns the link as
   * it is. With `{ state: "paused" }` it is connected and then paused.
   */
  async connect(agentId: string, fileId: string, params: ConnectFileParams = {}, options: CallOptions = {}): Promise<FileLink> {
    const link = await this.transport.data("attachFile", { params: { agentId, fileId } }, options);
    if (params.state === undefined || params.state === link.state) return link;
    return this.setState(agentId, fileId, params.state, options);
  }

  /** Activates or pauses the file for this agent only. */
  async setState(agentId: string, fileId: string, state: FileLinkState, options: CallOptions = {}): Promise<FileLink> {
    return this.transport.data("patchLink", { params: { agentId, fileId }, body: { state } }, options);
  }

  /**
   * Activates and/or pauses the file for this agent at a date (in the future, at most 366 days ahead). A date left
   * out keeps its current value; `null` clears it; `schedule(…, null)` clears both. The library applies it.
   */
  async schedule(agentId: string, fileId: string, schedule: FileScheduleParams | null, options: CallOptions = {}): Promise<FileLink> {
    if (schedule !== null && schedule.activateAt === undefined && schedule.pauseAt === undefined) {
      throw new PlaticUsageError("schedule needs at least one of activateAt or pauseAt (or null to clear both)");
    }
    const body = schedule === null ? null : { activateAt: utcOf("activateAt", schedule.activateAt), pauseAt: utcOf("pauseAt", schedule.pauseAt) };
    return this.transport.data("patchLink", { params: { agentId, fileId }, body: { schedule: body } }, options);
  }

  /** Disconnects the file from the agent. The file stays in the library. */
  async disconnect(agentId: string, fileId: string, options: CallOptions = {}): Promise<void> {
    await this.transport.call("unlinkFile", { params: { agentId, fileId } }, options);
  }

  /** The state of a processing job of a file this agent uses. */
  async job(agentId: string, fileId: string, uploadId: string, options: CallOptions = {}): Promise<FileJob> {
    return this.transport.data("getAgentFileJob", { params: { agentId, fileId, uploadId } }, options);
  }

  /**
   * `files.waitForJob` read through this agent: enough when you may edit the agent but not the library (a file
   * created with `attachment: { agentId }`). Returns the terminal job; a failed one is returned, not thrown.
   */
  async waitForJob(agentId: string, fileId: string, uploadId: string, options: WaitForJobOptions = {}): Promise<FileJob> {
    const path = `/v1/agents/${enc(agentId)}/files/${enc(fileId)}/jobs/${enc(uploadId)}`;
    return waitForJob(this.transport, (call) => this.job(agentId, fileId, uploadId, call), "getAgentFileJob", path, fileId, uploadId, options);
  }
}

const callOf = (options: CallOptions): CallOptions => ({ signal: options.signal, timeoutMs: options.timeoutMs, maxRetries: options.maxRetries });

/** Reads the job until it is terminal. Never retries the work. */
async function waitForJob(
  transport: Transport,
  read: (call: CallOptions) => Promise<FileJob>,
  operation: string,
  path: string,
  fileId: string,
  uploadId: string,
  options: WaitForJobOptions,
): Promise<FileJob> {
  const intervalMs = positive("intervalMs", options.intervalMs ?? 2_000);
  const timeoutMs = positive("timeoutMs", options.timeoutMs ?? 600_000);
  const call: CallOptions = { signal: options.signal, maxRetries: options.maxRetries };
  const started = Date.now();
  for (let reads = 1; ; reads += 1) {
    const job = await read(call);
    if (job.terminal) return job;
    const waitedMs = Date.now() - started;
    if (waitedMs >= timeoutMs) {
      throw new FileJobTimeoutError(`Job ${uploadId} of file ${fileId} is still ${job.status} after ${waitedMs} ms`, fileId, uploadId, job, waitedMs);
    }
    const info: RequestInfo = { operation, method: "GET", path, attempts: reads };
    await transport.wait(Math.min(intervalMs, timeoutMs - waitedMs), options.signal, info);
  }
}

async function bytesOf(data: FileBytes): Promise<Uint8Array> {
  let bytes: Uint8Array;
  if (data instanceof Uint8Array) bytes = data;
  else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else if (typeof Blob !== "undefined" && data instanceof Blob) {
    if (data.size > FILE_UPLOAD_MAX_BYTES) throw tooLarge(data.size);
    bytes = new Uint8Array(await data.arrayBuffer());
  } else if (ArrayBuffer.isView(data)) bytes = new Uint8Array((data as ArrayBufferView).buffer, (data as ArrayBufferView).byteOffset, (data as ArrayBufferView).byteLength);
  else throw new PlaticUsageError("data must be a Uint8Array, a Buffer, an ArrayBuffer or a Blob");
  if (bytes.byteLength === 0) throw new PlaticUsageError("data is empty");
  if (bytes.byteLength > FILE_UPLOAD_MAX_BYTES) throw tooLarge(bytes.byteLength);
  return bytes;
}

const tooLarge = (size: number) => new PlaticUsageError(`The library takes files of up to ${FILE_UPLOAD_MAX_BYTES} bytes (50 MiB); this one has ${size}`);

const UTF8_ENCODER = new TextEncoder();

function assertValidText(text: string): void {
  if (typeof text !== "string") throw new PlaticUsageError("text must be a string");
  if (text.trim().length === 0) throw new PlaticUsageError("text is empty");
  const size = UTF8_ENCODER.encode(text).byteLength;
  if (size > FILE_TEXT_MAX_BYTES) {
    throw new PlaticUsageError(`The library takes text of up to ${FILE_TEXT_MAX_BYTES} bytes (1 MiB); this one has ${size}`);
  }
}

function normalizeContentType(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const mediaType = value.split(";")[0]!.trim().toLowerCase();
  return mediaType || undefined;
}

function contentTypeOf(data: FileBytes, fileName: string): string {
  if (typeof Blob !== "undefined" && data instanceof Blob && data.type) {
    const type = normalizeContentType(data.type);
    if (type) return type;
  }
  const dot = fileName.lastIndexOf(".");
  return (dot >= 0 && MEDIA_TYPES[fileName.slice(dot + 1).toLowerCase()]) || "application/octet-stream";
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function utcOf(name: string, value: string | Date | null | undefined): string | null | undefined {
  if (!(value instanceof Date)) return value;
  if (Number.isNaN(value.getTime())) throw new PlaticUsageError(`schedule.${name} is an invalid Date`);
  return value.toISOString();
}
