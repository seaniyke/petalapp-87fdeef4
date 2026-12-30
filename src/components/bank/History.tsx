import { WindowPager, useWindow } from "@/components/Pager";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Search } from "lucide-react";
import { filterLines, type HistoryKind } from "@/lib/bank-history";
import type { HostedLine } from "@/server/rails/hosted";
import { Btn, Group, Row, Segmented, Sheet, Skeleton, day, naira, useAct } from "@/components/bank/kit";

/** One payment in a list, the same on the home screen and in the full history. */
export function LineRow({ line, onPick }: { line: HostedLine; onPick: (line: HostedLine) => void }) {
  const credit = line.direction === "credit";
  return (
    <Row tone={credit ? "good" : "plain"} icon={credit ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />} title={line.narration} sub={day(line.at)} onClick={() => onPick(line)}
      right={<span className={credit ? "text-[var(--qb-good)]" : undefined}>{credit ? "+" : "−"}{naira(line.amount)}</span>} />
  );
}

const KINDS: { value: HistoryKind; label: string }[] = [{ value: "all", label: "All" }, { value: "in", label: "Money in" }, { value: "out", label: "Money out" }];

/**
 * Every payment on the account, a page at a time, with search and money in / out. It stays mounted so the list, the
 * search and the place reached are still there after looking at one payment. `stamp` changes when the account does.
 */
export function HistorySheet({ open, onClose, onPick, stamp }: { open: boolean; onClose: () => void; onPick: (line: HostedLine) => void; stamp: unknown }) {
  const act = useAct();
  const [lines, setLines] = useState<HostedLine[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<HistoryKind>("all");
  const page = useRef(0), run = useRef(0);

  const load = useCallback((p: number) => {
    const id = ++run.current;
    setState("loading");
    act("activity.list", { page: p }).then((d) => {
      if (id !== run.current) return;
      if (!d || !Array.isArray(d.lines)) { setState("failed"); return; }
      page.current = p;
      setLines((was) => (p === 0 ? (d.lines as HostedLine[]) : [...(was ?? []), ...(d.lines as HostedLine[])]));
      setMore(d.more === true); setState("idle");
    }, () => { if (id === run.current) setState("failed"); });
  }, [act]);

  // New money in or out: what was loaded is out of date, so the next look starts from the newest again.
  useEffect(() => { run.current += 1; setLines(null); setMore(false); setState("idle"); }, [stamp]);
  useEffect(() => { if (open && lines === null && state === "idle") load(0); }, [open, lines, state, load]);

  const shown = useMemo(() => filterLines(lines ?? [], kind, query), [lines, kind, query]);
  const narrowed = kind !== "all" || query.trim() !== "";
  // A few lines at a time: the pager walks what is loaded and asks the bank for earlier payments when it runs out.
  const list = useWindow(shown, { hasMore: more, fetchMore: () => load(page.current + 1), busy: state === "loading", resetKey: `${kind}|${query.trim()}` });
  return (
    <Sheet open={open} onClose={onClose} title="All activity">
      <div className="flex flex-col gap-4 pb-2">
        <label className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5 rounded-2xl bg-muted px-4">
          <Search aria-hidden="true" className="h-[18px] w-[18px] text-muted-foreground" />
          <input type="search" aria-label="Search payments" placeholder="Search payments" value={query} onChange={(e) => setQuery(e.target.value.slice(0, 80))} className="h-12 min-w-0 bg-transparent text-[16px] text-foreground outline-hidden placeholder:text-muted-foreground" />
        </label>
        <Segmented label="Show" value={kind} onChange={setKind} options={KINDS} />
        {lines === null ? (
          state === "failed" ? (
            <div className="flex flex-col gap-3"><p role="alert" className="rounded-2xl bg-muted p-4 text-[14px] text-muted-foreground">Your payments can't be shown right now.</p><Btn tone="soft" onClick={() => load(0)}>Try again</Btn></div>
          ) : <div className="flex flex-col gap-2.5" aria-label="Loading payments">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[66px]" />)}</div>
        ) : (
          <>
            {shown.length ? <Group>{list.slice.map((l, i) => <LineRow key={`${list.page}-${i}`} line={l} onPick={onPick} />)}<WindowPager of={list} label="Activity pages" className="px-4 py-2.5" /></Group>
              : <p className="rounded-2xl bg-muted p-4 text-[14px] leading-snug text-muted-foreground">{!narrowed ? "Nothing yet. Money you receive or send will appear here." : more ? "Nothing matches in the payments loaded so far. Load earlier payments to look further back." : "No payment matches that."}</p>}
            {state === "failed" ? <p role="alert" className="text-center text-[14px] text-muted-foreground">Earlier payments couldn't be loaded. Try again.</p> : null}
            {more && shown.length === 0 ? <Btn tone="soft" busy={state === "loading"} onClick={() => load(page.current + 1)}>Load earlier payments</Btn> : null}
          </>
        )}
      </div>
    </Sheet>
  );
}
