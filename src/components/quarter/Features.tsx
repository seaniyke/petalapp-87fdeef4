import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { quarterRewards, quarterRewardsDo, quarterStudioSave } from "@/lib/quarter-console.functions";
import { PARTS, PART_WORDS, programOf, shows, type Part } from "@/lib/quarter-plan";
import { toast } from "@/lib/notify";
import { Toggle } from "./console-ui";
import { useDeskTalk } from "./desk-guide";
import { heading, hint, panel } from "./use-console";

type Business = { parts: Part[] | null; assistant_enabled: boolean };
const PART_SHORT: Record<Part, string> = { cards: "Pay by card", crypto: "Buy, hold and send", dollars: "Receive and hold" };

/** The one place a business chooses what its customers get. Each switch saves as it is flipped. */
export function Features({ partner, scope }: { partner: Business; scope: { partner?: string } }) {
  const queryClient = useQueryClient();
  const saveFn = useServerFn(quarterStudioSave);
  const { cofounder } = useDeskTalk();
  const save = useMutation({
    mutationFn: (change: { parts?: Part[]; helper?: boolean }) => saveFn({ data: { ...scope, ...change } }),
    onSuccess: async (r) => { if (!r.ok) toast.error(r.message); await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); },
    onError: () => { toast.error("That could not be saved. Try again."); },
  });
  const flip = (part: Part, on: boolean) => { if (!save.isPending) save.mutate({ parts: PARTS.filter((p) => (p === part ? on : shows(partner.parts, p))) }); };
  // Rewards: two switches of their own. The rules and the pool that pays for them live under Money.
  const loadRewards = useServerFn(quarterRewards), rewardsDo = useServerFn(quarterRewardsDo);
  const rewards = useQuery({ queryKey: ["quarter-rewards", scope.partner ?? null], queryFn: () => loadRewards({ data: scope }) });
  const program = rewards.data?.ok ? rewards.data.desk.program : null;
  const reward = useMutation({
    mutationFn: (change: { cashback?: boolean; referral?: boolean }) => rewardsDo({ data: { ...scope, action: "switch", body: change } }),
    onSuccess: async (r) => { if (!r.ok) toast.error(r.message); await queryClient.invalidateQueries({ queryKey: ["quarter-rewards"] }); },
    onError: () => { toast.error("That could not be saved. Try again."); },
  });
  const empty = rewards.data?.ok ? Number(rewards.data.desk.pool.balance) <= 0 : false;
  const helped = cofounder?.activity ?? null;
  const talks = helped && helped.conversations_month > 0 ? `${helped.conversations_month} ${helped.conversations_month === 1 ? "conversation" : "conversations"} in 30 days` : "Answers your customers' questions";
  return (
    <section aria-labelledby="features-h" className={panel} data-testid="features">
        <h2 id="features-h" className={heading}>What customers get</h2>
      <p className={hint}>Only your chosen services are shown. Identity and payment security stay included.</p>
      {!programOf(partner.parts) || programOf(partner.parts) === "bank" ? <p className="mt-3 text-sm text-muted-foreground"><span className="font-medium text-foreground">Included by default:</span> Sign in, identity checks, accounts, transfers, bills and payment links.</p> : null}
      <div className="mt-3 divide-y divide-border border-t border-border">
        {PARTS.filter((p) => shows(partner.parts, p)).map((p) => <Toggle key={p} label={p === "crypto" ? "Crypto & stablecoin wallet" : PART_WORDS[p].name} hint={PART_SHORT[p]} checked onChange={(on) => flip(p, on)} />)}
        <Toggle label="Customer helper" hint={talks} checked={partner.assistant_enabled} onChange={(on) => { if (!save.isPending) save.mutate({ helper: on }); }} />
      </div>
      {program ? (
        <div className="mt-5" role="group" aria-labelledby="rewards-group-h" data-testid="rewards-switches">
          <h3 id="rewards-group-h" className="text-[15px] font-semibold text-foreground">Rewards</h3>
          <div className="mt-1 divide-y divide-border border-y border-border">
            <Toggle label="Cashback" hint="Customers get a little back when they pay" checked={program.cashback.on} onChange={(on) => { if (!reward.isPending) reward.mutate({ cashback: on }); }} />
            <Toggle label="Referrals" hint="Customers earn for inviting friends" checked={program.referral.on} onChange={(on) => { if (!reward.isPending) reward.mutate({ referral: on }); }} />
          </div>
          {program.cashback.on || program.referral.on ? (
            <p className="mt-2 text-sm text-muted-foreground">{empty ? "Your rewards pool is empty, so nothing is given yet. " : ""}<Link to="/dashboard/rewards" search={scope} className="font-semibold text-foreground underline-offset-4 hover:underline">{empty ? "Add to your pool and set amounts" : "Set amounts and your pool"}</Link></p>
          ) : null}
        </div>
      ) : null}
      {/* What this business has not switched on stays out of the way until it wants more. */}
      {PARTS.some((p) => !shows(partner.parts, p)) ? (
        <details className="mt-4 border-t border-border pt-4" data-testid="add-more">
          <summary className="cursor-pointer list-none text-[15px] font-semibold text-foreground [&::-webkit-details-marker]:hidden">Add more <span className="font-normal text-muted-foreground">· {PARTS.filter((p) => !shows(partner.parts, p)).map((p) => PART_WORDS[p].name).join(", ")}</span></summary>
          <div className="mt-2 divide-y divide-border">
            {PARTS.filter((p) => !shows(partner.parts, p)).map((p) => <Toggle key={p} label={PART_WORDS[p].name} hint={PART_SHORT[p]} checked={false} onChange={(on) => flip(p, on)} />)}
          </div>
        </details>
      ) : null}
    </section>
  );
}
