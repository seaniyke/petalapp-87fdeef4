import { PagedList } from "@/components/Pager";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { quarterTeam, quarterTeamChange, quarterTeamInvite } from "@/lib/quarter-console.functions";
import { MAX_MEMBERS, ROLE_HINT, ROLE_LABEL, STAFF_ROLES, type StaffRole } from "@/lib/quarter-team";
import { toast } from "@/lib/notify";
import { field, heading, hint, label, panel, primaryBtn, quietBtn } from "@/components/quarter/use-console";

const pick = (on: boolean) => `h-9 rounded-lg px-3 text-sm font-semibold transition-colors ${on ? "bg-foreground text-background" : "border border-foreground/20 text-foreground hover:border-foreground"}`;

/** The owner's list of the people who help run the business, and the form that adds one. */
export function Team({ scope }: { scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const load = useServerFn(quarterTeam), invite = useServerFn(quarterTeamInvite), change = useServerFn(quarterTeamChange);
  const queryKey = ["quarter-team", scope.partner ?? null];
  const team = useQuery({ queryKey, queryFn: () => load({ data: scope }) });
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<StaffRole>("support");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const members = team.data?.ok ? team.data.members : [];

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const r = await invite({ data: { ...scope, email: email.trim(), role, name: name.trim() } });
      if (r.ok) {
        toast.success(r.member.joined ? `${r.member.email} is on your team.` : `${r.member.email} is added. They join the first time they sign in with that email.`);
        setEmail(""); setName("");
        await queryClient.invalidateQueries({ queryKey });
      } else setError(r.message);
    } catch { setError("They could not be added. Try again."); }
    setBusy(false);
  }
  async function update(member: string, next: { role?: StaffRole; remove?: boolean }) {
    setBusy(true); setError(null);
    try {
      const r = await change({ data: { ...scope, member, ...next } });
      if (!r.ok) setError(r.message);
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey });
    } catch { setError("That could not be saved. Try again."); }
    setBusy(false);
  }

  return (
    <section aria-labelledby="team-h" className={panel} aria-busy={busy}>
      <h2 id="team-h" className={heading}>Your team</h2>
      <p className={hint}>Add people to answer your customers. They can't see your money or settings.</p>

      {team.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading your team…</p>
        : team.isError || team.data?.ok === false ? <p role="alert" className="mt-4 text-sm text-destructive">Your team could not be loaded. Refresh to try again.</p>
        : members.length === 0 ? null : (
          <PagedList className="mt-4 divide-y divide-border" aria-label="Team members">
            {members.map((m) => (
              <li key={m.id} className="py-4" data-testid="team-member">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{m.name ?? m.email}</p>
                    <p className="truncate text-sm text-muted-foreground">{m.name ? `${m.email} · ` : ""}{m.joined ? "On the team" : "Waiting for them to sign in"}</p>
                  </div>
                  {removing === m.id
                    ? <button type="button" className={`${quietBtn} shrink-0 border-destructive text-destructive`} disabled={busy} onClick={() => { void update(m.id, { remove: true }); }}>Tap again to remove</button>
                    : <button type="button" className={`${quietBtn} shrink-0`} disabled={busy} onClick={() => setRemoving(m.id)}>Remove</button>}
                </div>
                <div role="group" aria-label={`Role for ${m.email}`} className="mt-3 flex flex-wrap gap-2">
                  {STAFF_ROLES.map((r) => <button key={r} type="button" aria-pressed={m.role === r} disabled={busy} className={pick(m.role === r)} onClick={() => { if (m.role !== r) void update(m.id, { role: r }); }}>{ROLE_LABEL[r]}</button>)}
                </div>
              </li>
            ))}
          </PagedList>
        )}

      {members.length >= MAX_MEMBERS ? <p className="mt-4 text-sm text-muted-foreground">Your team is full at {MAX_MEMBERS} people.</p> : (
        <form onSubmit={(e) => { void add(e); }} className="mt-5 space-y-4 border-t border-border pt-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>Their email
              <input type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} mt-1`} />
            </label>
            <label className={label}>Their name <span className="font-normal text-muted-foreground">(optional)</span>
              <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={`${field} mt-1`} />
            </label>
          </div>
          <div>
            <div role="group" aria-label="Role" className="flex flex-wrap gap-2">
              {STAFF_ROLES.map((r) => <button key={r} type="button" aria-pressed={role === r} className={pick(role === r)} onClick={() => setRole(r)}>{ROLE_LABEL[r]}</button>)}
            </div>
            <p className={hint}>{ROLE_HINT[role]}</p>
          </div>
          <button type="submit" className={primaryBtn} disabled={busy || !email.includes("@")}>Add to team</button>
        </form>
      )}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
