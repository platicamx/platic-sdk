import { PlaticError } from "./errors.js";

/** One page of a list: the items and the token of the next page (`null` on the last one). */
export interface Page<T> {
  data: T[];
  nextPageToken: string | null;
}

/** Page size and token of a list. Each list says its own `limit` range. */
export interface ListParams {
  limit?: number;
  /** `nextPageToken` of the previous page. */
  pageToken?: string;
}

/** Every item of every page, fetching the next page only when the previous one is used up. */
export async function* paginate<T>(fetchPage: (pageToken: string | undefined) => Promise<Page<T>>): AsyncGenerator<T, void, undefined> {
  const seen = new Set<string>();
  let pageToken: string | undefined;
  do {
    const page = await fetchPage(pageToken);
    yield* page.data;
    pageToken = page.nextPageToken ?? undefined;
    if (pageToken !== undefined) {
      if (seen.has(pageToken)) throw new PlaticError("The API returned the same nextPageToken twice; stopping instead of looping");
      seen.add(pageToken);
    }
  } while (pageToken !== undefined);
}
