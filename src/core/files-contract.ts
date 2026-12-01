import type {
  FileAcceptedEnvelope,
  FileAgentFilesPage,
  FileCreateFileInput,
  FileDeletingEnvelope,
  FileEnvelope,
  FileJobEnvelope,
  FileLinkEnvelope,
  FileMetadataSuggestionEnvelope,
  FilePatchLinkInput,
  FileUploadAcceptedEnvelope,
  FileUploadInput,
} from "../generated/files.js";

/*
 * Names for what `openapi/files-v1.json` generates (src/generated/files.ts). Every type here is the generated one;
 * only the names are the SDK's.
 */

/** A file of the workspace's library: processed once, used by any number of agents. */
export type LibraryFile = FileEnvelope["data"];
/** The processing of one upload, replacement, reprocess or refresh of a file. `terminal` once `ready` or `failed`. */
export type FileJob = FileJobEnvelope["data"];
/** How one agent uses a library file: `active` or `paused`, with an optional schedule. Live, outside versions. */
export type FileLink = FileLinkEnvelope["data"];
/** One file an agent uses: its link and a summary of the file. */
export type AgentFile = FileAgentFilesPage["data"][number];
/** HTTP 202: the library accepted the content; `uploadId` names the job that processes it. */
export type FileAccepted = FileAcceptedEnvelope["data"];
/** Where the bytes of a large file go: one `PUT` of the whole file. A capability: never log or store it. */
export type FileUploadSession = NonNullable<FileUploadAcceptedEnvelope["upload"]>;
/** The file is being deleted: no agent sees it from now on, and the library purges it. */
export type FileDeletion = FileDeletingEnvelope["data"];
/** What the model suggests from the content. Nothing is saved. */
export type FileMetadataSuggestion = FileMetadataSuggestionEnvelope["data"];

export type FileKind = LibraryFile["kind"];
export type FileContent = NonNullable<LibraryFile["content"]>;
export type FileDownload = NonNullable<LibraryFile["download"]>;
export type FileAffectedAgents = NonNullable<LibraryFile["affectedAgents"]>;
export type FileRefresh = NonNullable<LibraryFile["refresh"]>;
export type FileJobStatus = FileJob["status"];
export type FileJobError = NonNullable<FileJob["error"]>;
export type FileJobTrigger = NonNullable<FileJob["trigger"]>;
export type FileModeration = FileJob["moderation"];
export type FileLinkState = FileLink["state"];
export type FileLinkSchedule = NonNullable<FileLink["schedule"]>;

/** How often a web page is read again, in hours. */
export const REFRESH_INTERVAL_HOURS = [6, 12, 24, 48, 72, 168, 336, 720] as const;
export type FileRefreshInterval = (typeof REFRESH_INTERVAL_HOURS)[number];
/** Keep a web page up to date; null turns it off. */
export type FileRefreshInput = NonNullable<Extract<FileCreateFileInput, { type: "url" }>["refresh"]> | null;
/** Create the file attached to this agent. Through the API the link activates when the file is ready. */
export type FileAttachment = NonNullable<FileUploadInput["attachment"]>;
/** Dates in UTC with milliseconds, in the future, at most 366 days ahead. Null clears one. */
export type FileScheduleInput = NonNullable<FilePatchLinkInput["schedule"]>;

/** A page of the library. */
export interface LibraryFilePage {
  data: LibraryFile[];
  nextPageToken: string | null;
}

/** A page of the files an agent uses. */
export interface AgentFilePage {
  data: AgentFile[];
  nextPageToken: string | null;
}
