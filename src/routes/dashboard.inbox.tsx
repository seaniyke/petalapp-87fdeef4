import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { quarterCustomer, quarterInbox, quarterInboxClose, quarterInboxReply, quarterInboxThread } from "@/lib/quarter-console.functions";
import { field, naira, panel, primaryBtn, quietBtn, useQuarterConsole, when } from "@/components/quarter/use-console";

const TITLE = "Inbox | Quarter";
const DESCRIPTION = "Customers waiting for an answer from your team, and every conversation you have had with them.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILTERS = [{ id: "waiting", label: "Waiting for you" }, { id: "open", label: "All open" }, { id: "closed", label: "Closed" }] as const;
type Filter = (typeof FILTERS)[number]["id"];
const isFilter = (v: unknown): v is Filter => FILTERS.some((f) => f.id === v);
const PAGE = 20;

export const Route = createFileRoute("/dashboard/inbox")({
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { partner?: string; show?: Filter; page?: number; open?: string } => {
    const p = s["partner"], show = s["show"], page = Number(s["page"]), open = s["open"];
    return { ...(typeof p === "string" ? { partner: p } : {}), ...(isFilter(show) && show !== "waiting" ? { show } : {}), ...(Number.isInteger(page) && page > 1 ? { page } : {}), ...(typeof open === "string" && UUID.test(open) ? { open } : {}) };
  },
  component: InboxPage,
});

type Row = { id: string; status: "open" | "closed"; waiting: boolean; handed_over: boolean; last_message_at: string; customer_id: string; customer: string; preview: string };

function InboxPage() {
  const c = useQuarterConsole();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const load = useServerFn(quarterInbox);
  const show: Filter = search.show ?? "waiting", page = search.page ?? 1, open = search.open ?? null;
  const list = useQuery({
    queryKey: ["quarter-inbox", c.scope.partner ?? null, show, page],
    queryFn: () => load({ data: { ...c.scope, filter: show, offset: (page - 1) * PAGE } }),
    enabled: Boolean(c.data?.partner), refetchInterval: 20_000,
  });
  if (!c.data?.partner) return null;
  const rows = (list.data?.ok ? list.data.rows : []) as Row[];
  const total = list.data?.ok ? list.data.total : null;
  const go = (next: { show?: Filter; page?: number; open?: string | null }) => { void navigate({ to: ".", search: { ...c.scope, ...(next.show && next.show !== "waiting" ? { show: next.show } : {}), ...(next.page && next.page > 1 ? { page: next.page } : {}), ...(next.open ? { open: next.open } : {}) }, resetScroll: false }); };
  // A conversation opened from an email or after a reply may not be on this page of the list: it still shows.
  const listed = open ? rows.some((r) => r.id === open) : true;

  return (
    <div className="space-y-5">
      <div role="group" aria-label="Show" className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={show === f.id} onClick={() => go({ show: f.id })}
            className={`h-9 shrink-0 rounded-lg px-3 text-sm font-semibold transition-colors ${show === f.id ? "bg-foreground text-background" : "border border-foreground/20 text-foreground hover:border-foreground"}`}>
            {f.label}
          </button>
        ))}
      </div>
      {open && !listed ? <section aria-label="Conversation" className={panel}><Conversation thread={open} scope={c.scope} onMoved={(id) => go({ show, page, open: id })} /></section> : null}
      <section aria-label="Conversations" className={panel}>
        {list.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading your inbox…</p>
          : list.isError || list.data?.ok === false ? <p role="alert" className="text-sm text-destructive">Your inbox could not be loaded. Refresh to try again.</p>
          : rows.length === 0 ? <p className="text-sm text-muted-foreground">{show === "waiting" ? "Nobody is waiting. When a customer asks for a person, they appear here." : show === "open" ? "No open conversations." : "No closed conversations yet."}</p>
          : (
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id} className="py-4" data-testid="inbox-row">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">{r.customer}{r.waiting ? <span className="ml-2 inline-block h-2 w-2 rounded-full bg-destructive align-middle"><span className="sr-only">Waiting for you</span></span> : null}</p>
                      <p className="truncate text-sm text-muted-foreground">{r.preview || "No message"}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{when(r.last_message_at)}{r.handed_over ? " · Handed over by the assistant" : ""}</p>
                    </div>
                    <button type="button" className={`${quietBtn} shrink-0`} aria-expanded={open === r.id} onClick={() => go({ show, page, open: open === r.id ? null : r.id })}>{open === r.id ? "Close" : "Open"}</button>
                  </div>
                  {open === r.id ? <Conversation thread={r.id} scope={c.scope} onMoved={(id) => go({ show, page, open: id })} /> : null}
                </li>
              ))}
            </ul>
          )}
      </section>
      {total !== null && total > PAGE ? (
        <nav aria-label="Pages" className="flex items-center justify-between text-sm text-muted-foreground">
          <button type="button" className={quietBtn} disabled={page <= 1} onClick={() => go({ show, page: page - 1 })}>Previous</button>
          <p>{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, total)} of {total}</p>
          <button type="button" className={quietBtn} disabled={page * PAGE >= total} onClick={() => go({ show, page: page + 1 })}>Next</button>
        </nav>
      ) : null}
    </div>
  );
}

const newKey = () => crypto.randomUUID().replace(/-/g, "");

/** One conversation: who the customer is, what was said, and the box to answer in. It keeps looking for new messages. */
function Conversation({ thread, scope, onMoved }: { thread: string; scope: { partner?: string }; onMoved: (id: string) => void }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterInboxThread), reply = useServerFn(quarterInboxReply), close = useServerFn(quarterInboxClose), who = useServerFn(quarterCustomer);
  const view = useQuery({ queryKey: ["quarter-inbox-thread", scope.partner ?? null, thread], queryFn: () => load({ data: { ...scope, thread } }), refetchInterval: 8000 });
  const d = view.data?.ok ? view.data : null;
  const customerId = d?.customer_id ?? null;
  const person = useQuery({ queryKey: ["quarter-customer", scope.partner ?? null, customerId], queryFn: () => who({ data: { ...scope, customer_id: customerId! } }), enabled: Boolean(customerId), staleTime: 20_000 });
  const p = person.data?.ok ? person.data : null;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());
  const end = useRef<HTMLDivElement>(null);
  const count = d?.messages.length ?? 0;
  useEffect(() => { if (count) end.current?.scrollIntoView({ block: "nearest" }); }, [count]);
  const refresh = async () => { await Promise.all([queryClient.invalidateQueries({ queryKey: ["quarter-inbox"] }), queryClient.invalidateQueries({ queryKey: ["quarter-inbox-thread"] }), queryClient.invalidateQueries({ queryKey: ["quarter-console"] })]); };

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await reply({ data: { ...scope, thread, body, key: key.current } });
      if (r.ok) { setText(""); key.current = newKey(); await refresh(); if (r.thread_id !== thread) onMoved(r.thread_id); }
      else setError(r.message);
    } catch { setError("Your reply was not sent. Try again."); }
    setBusy(false);
  }
  async function finish() {
    setBusy(true); setError(null);
    try {
      const r = await close({ data: { ...scope, thread } });
      if (!r.ok) setError(r.message);
      await refresh();
    } catch { setError("That could not be closed. Try again."); }
    setBusy(false);
  }

  if (view.isPending) return <p role="status" className="mt-4 text-sm text-muted-foreground">Loading the conversation…</p>;
  if (!d) return <p role="alert" className="mt-4 text-sm text-destructive">That conversation could not be loaded.</p>;
  const fact = "min-w-0 rounded-xl bg-background p-3";
  return (
    <div className="mt-4 space-y-4 rounded-2xl bg-muted p-4" data-testid="inbox-thread">
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className={fact}><dt className="text-muted-foreground">Customer</dt><dd className="mt-0.5 truncate font-medium text-foreground">{d.customer}</dd>{d.email ? <dd className="truncate text-muted-foreground">{d.email}</dd> : null}</div>
        <div className={fact}><dt className="text-muted-foreground">Balance</dt><dd className="mt-0.5 font-medium tabular-nums text-foreground">{person.isPending ? "…" : p?.balance ? (p.balance.currency === "ngn" ? naira(p.balance.available) : `${p.balance.available} ${p.balance.currency.toUpperCase()}`) : "Not available"}</dd>
          <dd><Link to="/dashboard/customers" search={{ ...scope, open: d.customer_id }} className="font-medium text-foreground underline underline-offset-4">Their account</Link></dd></div>
      </dl>
      <ol aria-label="Messages" className="flex max-h-[26rem] flex-col gap-2 overflow-y-auto">
        {d.messages.map((m) => (
          <li key={m.id} className={`flex max-w-[88%] flex-col ${m.from === "staff" ? "items-end self-end" : "self-start"}`}>
            <p className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${m.from === "staff" ? "bg-foreground text-background" : "bg-background text-foreground"}`}>{m.body}</p>
            <span className="mt-1 px-1 text-xs text-muted-foreground">{m.from === "staff" ? (m.staff_name ?? "Team") : m.from === "assistant" ? "Assistant, for the customer" : d.customer} · {when(m.created_at)}</span>
          </li>
        ))}
        <div ref={end} />
      </ol>
      <form onSubmit={(e) => { void send(e); }} className="space-y-3">
        <label className="block"><span className="sr-only">Your reply</span>
          <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, 2000))} rows={3} placeholder={d.thread.status === "closed" ? "Write to start a new conversation with this customer" : "Write your reply"} className={`${field} h-auto py-3 leading-relaxed`} />
        </label>
        <p className="text-xs text-muted-foreground">The customer sees this in their app. Never ask for a PIN, a code or a full card number.</p>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryBtn} disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send reply"}</button>
          {d.thread.status === "open" ? <button type="button" className={quietBtn} disabled={busy} onClick={() => { void finish(); }}>Close conversation</button> : null}
        </div>
      </form>
    </div>
  );
}
