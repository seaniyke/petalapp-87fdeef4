/**
 * Pager — one small, consistent way to page through any long list.
 *
 * Deliberately plain: a count on the left ("1–10 of 42"), compact page
 * buttons on the right with ellipses when there are many pages. Hides
 * itself entirely when everything already fits on one page, so short
 * lists stay clean.
 */
import { Children, useMemo, useRef, useState, useEffect, type ComponentProps, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { LIST_PAGE, needsMore, pageCountOf, pageOf } from "@/lib/paging";

export type PagerProps = {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
  /** What the rows are, for the count line. Defaults to "items". */
  noun?: string;
  className?: string;
};

/** Page numbers to show: always first/last, the current one and neighbours. */
export function pageWindow(page: number, pageCount: number): (number | "gap")[] {
  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, i) => i + 1);
  }
  const out: (number | "gap")[] = [1];
  const from = Math.max(2, page - 1);
  const to = Math.min(pageCount - 1, page + 1);
  if (from > 2) out.push("gap");
  for (let i = from; i <= to; i++) out.push(i);
  if (to < pageCount - 1) out.push("gap");
  out.push(pageCount);
  return out;
}

export function Pager({
  page,
  pageCount,
  total,
  pageSize,
  onPage,
  noun = "items",
  className,
}: PagerProps) {
  if (pageCount <= 1) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  const window = pageWindow(page, pageCount);

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3",
        className,
      )}
    >
      <p className="text-xs font-medium text-muted-foreground tabular-nums">
        {first}–{last} of {total} {noun}
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className="grid h-8 w-8 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        {window.map((entry, i) =>
          entry === "gap" ? (
            <span
              key={`gap-${i}`}
              className="px-1 text-xs font-medium text-muted-foreground"
              aria-hidden
            >
              …
            </span>
          ) : (
            <button
              key={entry}
              type="button"
              aria-label={`Page ${entry}`}
              aria-current={entry === page ? "page" : undefined}
              onClick={() => onPage(entry)}
              className={cn(
                "h-8 min-w-8 rounded-md px-2 text-xs font-bold tabular-nums transition-colors",
                entry === page
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted",
              )}
            >
              {entry}
            </button>
          ),
        )}
        <button
          type="button"
          aria-label="Next page"
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
          className="grid h-8 w-8 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/** Slice a client-side array into pages and keep the page in range. */
export function usePaged<T>(items: T[], pageSize = 10) {
  const [page, setPage] = useState(1);
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    if (page > pageCount) setPage(1);
  }, [page, pageCount]);

  const slice = useMemo(
    () => items.slice((page - 1) * pageSize, page * pageSize),
    [items, page, pageSize],
  );

  return { page, setPage, pageCount, total, pageSize, slice };
}

const stepBtn = "grid h-9 w-9 shrink-0 place-items-center rounded-md border border-border text-foreground transition-colors hover:bg-muted disabled:opacity-35 disabled:hover:bg-transparent";

/**
 * The small pager under every short list: back, "Page 2 of 5", forward. It hides itself when everything fits on
 * one page. `pageCount` is left out while the server still has more to give, so the line reads "Page 2".
 */
export function StepPager({ page, pageCount, hasPrev, hasNext, onPrev, onNext, busy = false, label = "Pages", className }: {
  page: number; pageCount?: number | undefined; hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void; busy?: boolean; label?: string; className?: string | undefined;
}) {
  if (!hasPrev && !hasNext) return null;
  return (
    <nav aria-label={label} data-testid="step-pager" className={cn("flex items-center justify-between gap-3 pt-3", className)}>
      <button type="button" aria-label="Previous page" className={stepBtn} disabled={!hasPrev || busy} onClick={onPrev}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
      <p role="status" className="text-xs font-semibold tabular-nums text-muted-foreground">{busy ? "Loading…" : `Page ${page}${pageCount ? ` of ${pageCount}` : ""}`}</p>
      <button type="button" aria-label="Next page" className={stepBtn} disabled={!hasNext || busy} onClick={onNext}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
    </nav>
  );
}

/**
 * Pages through rows the screen already holds, and asks for more when the next page is not here yet. Used by
 * every list that reads from the server a page at a time: the list shows `size` lines, never the whole buffer.
 */
export function useWindow<T>(rows: readonly T[], o: { size?: number; hasMore?: boolean; fetchMore?: () => unknown; busy?: boolean; resetKey?: unknown } = {}) {
  const size = o.size ?? LIST_PAGE, hasMore = Boolean(o.hasMore), busy = Boolean(o.busy);
  const [at, setPage] = useState(1);
  /** The page asked for while its rows were still on their way. */
  const want = useRef<number | null>(null);
  // A new filter or search starts again from the first page, decided while drawing so no stale page is ever shown.
  const [key, setKey] = useState(o.resetKey);
  if (key !== o.resetKey) { setKey(o.resetKey); setPage(1); want.current = null; }
  const loaded = pageCountOf(rows.length, size);
  // Rows can shrink under the reader (a filter, a refresh): the page shown is never past the last one.
  const page = Math.min(at, loaded);
  useEffect(() => { if (want.current !== null && rows.length > (want.current - 1) * size) { setPage(want.current); want.current = null; } }, [rows.length, size]);
  // A request that brought nothing new (or failed) leaves the reader where they were.
  useEffect(() => { if (!busy && want.current !== null && rows.length <= (want.current - 1) * size) want.current = null; }, [busy, rows.length, size]);
  const next = () => {
    if (needsMore(rows.length, page, hasMore, size) && o.fetchMore) { want.current = page + 1; void o.fetchMore(); }
    else if (page < loaded) setPage(page + 1);
  };
  return {
    page, slice: pageOf(rows, page, size), hasPrev: page > 1, hasNext: page < loaded || hasMore, busy,
    pageCount: hasMore ? undefined : loaded, prev: () => setPage(Math.max(1, page - 1)), next, setPage,
  };
}

/** The pager for a `useWindow` list. */
export function WindowPager({ of, label, className }: { of: ReturnType<typeof useWindow>; label?: string; className?: string }) {
  return <StepPager page={of.page} pageCount={of.pageCount} hasPrev={of.hasPrev} hasNext={of.hasNext} onPrev={of.prev} onNext={of.next} busy={of.busy} {...(label ? { label } : {})} className={className} />;
}

/**
 * A list that shows a few of its rows at a time. Drop-in for a `<ul>` whose rows are already on the screen:
 * the same rows, a page of them, with the pager underneath.
 */
export function PagedList({ children, size = LIST_PAGE, label, pagerClassName, after, ...rest }: ComponentProps<"ul"> & { size?: number; label?: string; pagerClassName?: string; /** Shown between the rows and the pager. */ after?: ReactNode }) {
  const w = useWindow(Children.toArray(children), { size });
  return (
    <>
      <ul {...rest}>{w.slice}</ul>
      {after}
      <WindowPager of={w} {...(label ? { label } : {})} {...(pagerClassName ? { className: pagerClassName } : {})} />
    </>
  );
}
