import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { quarterOwnerConnect, quarterOwnerConnectResolve, quarterOwnerRequests, type OwnerMovement, type OwnerReview } from "@/lib/quarter-owner.functions";
import { Empty } from "./Shell";
import { heading, naira, panel, primaryBtn, quietBtn, when } from "./use-console";

export function OwnerRequests() {
  const load = useServerFn(quarterOwnerRequests);
  const [page, setPage] = useState(1);
  const found = useQuery({ queryKey: ["quarter-owner-requests", page], queryFn: () => load({ data: { page } }) });
  const pages = Math.max(1, Math.ceil((found.data?.total ?? 0) / 20));
  return <section className={panel} aria-labelledby="requests-title">
    <h2 id="requests-title" className={heading}>What people are asking for</h2>
    <p className="mt-1 text-sm text-muted-foreground">Topics only. No questions or personal details are saved here.</p>
    {found.isPending ? <p role="status" className="mt-4">Loading requests…</p> : found.isError || !found.data.ok ? <p role="alert" className="mt-4">Requests could not be loaded.</p> : found.data.rows.length === 0 ? <Empty title="No unmet requests yet" /> : <ul className="qd-rows mt-4">{found.data.rows.map((r) => <li key={r.id} className="py-4"><p className="font-semibold">{r.topic}</p><p className="mt-1 text-sm text-muted-foreground">{r.asks} {r.asks === 1 ? "request" : "requests"} · {r.day} · {r.surface === "dashboard" ? "Business dashboard" : "Front page"}</p></li>)}</ul>}
    {pages > 1 ? <div className="mt-4 flex items-center justify-between gap-2"><button className={quietBtn} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>{page} / {pages}</span><button className={quietBtn} disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button></div> : null}
  </section>;
}

export function OwnerConnect() {
  const load = useServerFn(quarterOwnerConnect);
  const board = useQuery({ queryKey: ["quarter-owner-connect"], queryFn: () => load() });
  return <section className={panel} aria-labelledby="connect-review-title">
    <h2 id="connect-review-title" className={heading}>Payments needing your attention</h2>
    <p className="mt-1 text-sm text-muted-foreground">Check the bank’s record before deciding. Nothing here sends money again.</p>
    {board.isPending ? <p role="status" className="mt-4">Loading payments…</p> : board.isError || !board.data.ok ? <p role="alert" className="mt-4">Payments could not be loaded.</p> : <>
      {board.data.payouts.length + board.data.refunds.length + board.data.reviews.length === 0 ? <Empty title="Nothing needs your attention" /> : null}
      {([['payouts', board.data.payouts], ['refunds', board.data.refunds], ['reviews', board.data.reviews]] as const).map(([kind, rows]) => rows.length ? <div key={kind} className="mt-5"><h3 className="font-semibold">{kind === "payouts" ? "Payouts" : kind === "refunds" ? "Refunds" : "Held for review"}</h3><ul className="qd-rows">{rows.map((r) => <Resolve key={r.id} kind={kind} row={r} />)}</ul>{rows.length === 100 ? <p className="text-sm text-muted-foreground">Showing the oldest 100. Refresh after resolving them to see more.</p> : null}</div> : null)}
    </>}
    <button type="button" className={`${quietBtn} mt-4`} disabled={board.isFetching} onClick={() => { void board.refetch(); }}>Refresh payments</button>
  </section>;
}

function Resolve({ kind, row }: { kind: "payouts" | "refunds" | "reviews"; row: OwnerMovement | OwnerReview }) {
  const save = useServerFn(quarterOwnerConnectResolve);
  const client = useQueryClient();
  const [choice, setChoice] = useState<"successful" | "failed" | "reviewed" | null>(null);
  const [checked, setChecked] = useState(false);
  const mutation = useMutation({ mutationFn: save, onSuccess: async (r) => { if (r.ok) { setChoice(null); setChecked(false); await client.invalidateQueries({ queryKey: ["quarter-owner-connect"] }); } } });
  const movement = "amount" in row ? row : null;
  return <li className="py-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{movement ? naira(movement.amount) : "Payment held for review"}</p><p className="mt-1 text-sm text-muted-foreground">{movement ? `${movement.destination.account_name ?? "Bank account"} · ${movement.destination.account_number}` : "Check this payment before closing its review."}</p></div><Link to="/dashboard/connect" search={{ partner: row.partner_id }} className={quietBtn}>Open business</Link></div>
    <p className="mt-2 break-all text-sm text-muted-foreground">Reference {row.id}</p>
    <p className="mt-1 text-sm text-muted-foreground">{when("updated_at" in row ? row.updated_at : row.created_at)}</p>
    {choice === null ? <div className="mt-3 flex flex-wrap gap-2">{kind === "reviews" ? <button className={quietBtn} onClick={() => setChoice("reviewed")}>Close review</button> : <><button className={quietBtn} onClick={() => setChoice("successful")}>Bank confirms paid</button><button className={quietBtn} onClick={() => setChoice("failed")}>Bank confirms not sent</button></>}</div> : <div className="qd-inline-form">
      <p className="text-sm">{choice === "successful" ? "Record this as paid. No second transfer will be sent." : choice === "failed" ? "Record that the bank did not send it. Reserved money will be returned." : "Close the review only after checking and resolving the payment."}</p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />I checked the bank record and this is its confirmed result.</label>
      <div className="flex flex-wrap gap-2"><button className={primaryBtn} disabled={!checked || mutation.isPending} onClick={() => mutation.mutate({ data: { kind, id: row.id, ...(choice === "reviewed" ? {} : { status: choice }) } })}>{mutation.isPending ? "Saving…" : "Confirm result"}</button><button className={quietBtn} disabled={mutation.isPending} onClick={() => { setChoice(null); setChecked(false); mutation.reset(); }}>Cancel</button></div>
      {mutation.isError ? <p role="alert">That could not be saved. Check again before trying.</p> : mutation.data && !mutation.data.ok ? <p role="alert">{mutation.data.message}</p> : null}
    </div>}
  </li>;
}
