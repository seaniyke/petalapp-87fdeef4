/**
 * One rule for every list in Quarter (the business dashboard and the customer's app): a list never shows more
 * than a few lines at once. The screen pages through them, and the server hands them out a page at a time.
 */
export const LIST_PAGE = 4;
/** The most rows any one request may ask for (downloads read their file in pages this size). */
export const LIST_PAGE_MAX = 50;

/** A page size a caller asked for, kept inside what the server allows. Anything odd becomes the standard page. */
export function pageLimit(asked: unknown, fallback: number = LIST_PAGE): number {
  const n = typeof asked === "number" ? asked : typeof asked === "string" && asked.trim() !== "" ? Number(asked) : NaN;
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, LIST_PAGE_MAX);
}

/** How many pages a count of rows makes; an empty list is still one page. */
export const pageCountOf = (total: number, size: number = LIST_PAGE) => Math.max(1, Math.ceil(Math.max(0, total) / size));

/** The rows of one page (pages start at 1). A page past the end is empty. */
export function pageOf<T>(rows: readonly T[], page: number, size: number = LIST_PAGE): T[] {
  const p = Math.max(1, Math.floor(page));
  return rows.slice((p - 1) * size, p * size);
}

/** Whether the screen must ask the server for more before it can show the page after `page`. */
export function needsMore(loaded: number, page: number, hasMore: boolean, size: number = LIST_PAGE): boolean {
  return hasMore && loaded < (page + 1) * size;
}
