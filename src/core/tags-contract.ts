/*
 * Types of `/v1/tags` and `/v1/custom-fields`, written by hand from the API's route handlers: the routes have no
 * OpenAPI yet. Every answer comes in the envelope, for one workspace; the list of custom fields carries the fields every
 * contact has next to `data` (`defaultFields`). Fields the API adds later reach you at runtime even when they are not
 * typed here.
 */

/** A tag of the workspace's contacts and conversations. */
export interface Tag {
  id: string;
  /** What contacts and conversations carry in `tags`. */
  name: string | null;
  /** `active`; values written by older versions of Platica pass through. */
  status: string | null;
  /** The agent applies it by itself when `criteria` holds. */
  automatic: boolean;
  /** When the agent applies it, in words. */
  criteria: string;
  /** Emails of the users in charge. */
  owners: string[];
  creationDate: string | null;
  lastUpdate: string | null;
}

/** `tags.delete`. */
export interface TagDeletion {
  id: string;
  deleted: true;
}

/** What `tags.create` takes. */
export interface CreateTagParams {
  /** 1 to 100 characters. The API does not check that it is unique. */
  name: string;
  /** Up to 500 characters. */
  criteria?: string;
  automatic?: boolean;
  /** Emails of the users in charge. */
  owners?: string[];
}

/** What `tags.update` changes. The name cannot change. */
export interface UpdateTagParams {
  criteria?: string;
  automatic?: boolean;
  owners?: string[];
}

/** The types of a custom field. */
export type CustomFieldType = "text" | "textList" | "number" | "numberList" | "date" | "email" | "phone" | "imageUrl" | "imageUrlList" | "fileUrl" | "fileUrlList" | "select";

/** An option of a `select` field. A contact stores the option's `id`. */
export interface CustomFieldOption {
  id: string;
  label: string;
  color?: string;
  order: number;
  archived?: boolean;
}

/** An option to write: `id` is derived from `label` when left out. */
export interface CustomFieldOptionInput {
  id?: string;
  label: string;
  color?: string;
  order?: number;
  archived?: boolean;
}

/** A custom field of the workspace's contacts. */
export interface CustomField {
  /** Derived from the name when it was created; the key of `customFields` on a contact. */
  id: string;
  name: string;
  type: CustomFieldType | (string & {});
  /** The agent fills it by itself from the conversation. */
  automatic: boolean;
  /** The agent may replace a value the contact already has. */
  overwritable: boolean;
  description: string;
  status: string;
  /** `select` only: the options are a sequence (a pipeline's stages). */
  ordered?: boolean;
  /** `select` only. */
  options?: CustomFieldOption[];
}

/** A field every contact has (`name`, `email`, `phoneNumber`, …), listed for reference. */
export interface DefaultContactField {
  id: string;
  name: string;
  type: string;
  description: string;
}

/** `customFields.list`: the custom fields of the workspace, and the fields every contact has. */
export interface CustomFieldCatalog {
  customFields: CustomField[];
  defaultFields: DefaultContactField[];
}

/** What `customFields.create` takes. */
export interface CreateCustomFieldParams {
  /** 1 to 100 characters. Its id is derived from it and can never be used again, even after the field is deleted. */
  name: string;
  type: CustomFieldType;
  /** Up to 500 characters. */
  description?: string;
  automatic?: boolean;
  overwritable?: boolean;
  /** Required, and not empty, for `select`; up to 50. */
  options?: CustomFieldOptionInput[];
  ordered?: boolean;
}

/** What `customFields.update` changes; at least one. The name and the type cannot change. */
export interface UpdateCustomFieldParams {
  description?: string;
  automatic?: boolean;
  overwritable?: boolean;
  /** `select` only: replaces every option. */
  options?: CustomFieldOptionInput[];
  ordered?: boolean;
}

/** `customFields.delete`: the field and how many contacts lost its value. */
export interface CustomFieldDeletion {
  id: string;
  deleted: true;
  clientsUpdated: number;
}
