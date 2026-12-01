import type { CallOptions, Transport } from "../core/http.js";
import type {
  CreateCustomFieldParams,
  CreateTagParams,
  CustomFieldCatalog,
  CustomFieldDeletion,
  Tag,
  TagDeletion,
  UpdateCustomFieldParams,
  UpdateTagParams,
} from "../core/tags-contract.js";

/**
 * `/v1/tags`: the tags of the workspace's contacts and conversations. Every call acts on one workspace: a credential
 * that covers several needs the client's `workspace` option.
 */
export class Tags {
  constructor(private readonly transport: Transport) {}

  /** Every tag of the workspace, the most recently changed first. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<Tag[]> {
    return this.transport.data("listTags", {}, options);
  }

  /**
   * Creates a tag and returns its id. Sent once, never retried: the API does not check that the name is unique, so a
   * repeat would make a second tag with the same name.
   */
  async create(params: CreateTagParams, options: CallOptions = {}): Promise<{ id: string }> {
    return this.transport.data("createTag", { body: params }, options);
  }

  /** Changes `criteria`, `automatic` or `owners`. A tag cannot be renamed. */
  async update(tagId: string, changes: UpdateTagParams, options: CallOptions = {}): Promise<{ id: string }> {
    return this.transport.data("updateTag", { params: { tagId }, body: changes }, options);
  }

  /**
   * Deletes the tag: it is no longer listed and cannot be applied. Sent once, never retried: deleting it again answers
   * `NotFoundError` `TAG_NOT_FOUND`, as does a tag that never existed.
   */
  async delete(tagId: string, options: CallOptions = {}): Promise<TagDeletion> {
    return this.transport.data("deleteTag", { params: { tagId } }, options);
  }
}

/**
 * `/v1/custom-fields`: the fields the workspace adds to its contacts (at most 25 active). Every call acts on one
 * workspace: a credential that covers several needs the client's `workspace` option.
 */
export class CustomFields {
  constructor(private readonly transport: Transport) {}

  /**
   * The custom fields of the workspace, and the fields every contact has (`defaultFields`, named in Spanish). One
   * list, without pagination.
   */
  async list(options: CallOptions = {}): Promise<CustomFieldCatalog> {
    const answer = await this.transport.call("listCustomFields", {}, options);
    const defaultFields = (answer.body as { defaultFields?: unknown } | null)?.defaultFields;
    return { customFields: answer.data, defaultFields: Array.isArray(defaultFields) ? (defaultFields as CustomFieldCatalog["defaultFields"]) : [] };
  }

  /**
   * Creates a field and returns its id, derived from the name. Sent once, never retried: a repeat answers
   * `ConflictError` `CUSTOM_FIELD_ALREADY_EXISTS` (`details.id`), as does a name whose id was used before, even by a
   * deleted field. `InvalidRequestError` `CUSTOM_FIELD_LIMIT_REACHED` at 25 active fields.
   */
  async create(params: CreateCustomFieldParams, options: CallOptions = {}): Promise<{ id: string }> {
    return this.transport.data("createCustomField", { body: params }, options);
  }

  /** Changes the description, `automatic`, `overwritable` or a `select` field's options. Name and type cannot change. */
  async update(fieldId: string, changes: UpdateCustomFieldParams, options: CallOptions = {}): Promise<{ id: string }> {
    return this.transport.data("updateCustomField", { params: { fieldId }, body: changes }, options);
  }

  /**
   * Deletes the field and removes its value from every contact (`clientsUpdated`). Sent once, never retried: deleting
   * it again answers `NotFoundError` `CUSTOM_FIELD_NOT_FOUND`.
   */
  async delete(fieldId: string, options: CallOptions = {}): Promise<CustomFieldDeletion> {
    return this.transport.data("deleteCustomField", { params: { fieldId } }, options);
  }
}
