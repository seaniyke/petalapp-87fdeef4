import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { quarterStudioSave } from "@/lib/quarter-console.functions";
import { PARTS, PART_WORDS, PROGRAM_WORDS, programOf, shows, type Part } from "@/lib/quarter-plan";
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
  const helped = cofounder?.activity ?? null;
  const talks = helped && helped.conversations_month > 0 ? `${helped.conversations_month} ${helped.conversations_month === 1 ? "conversation" : "conversations"} in 30 days` : "Answers your customers' questions";
  return (
    <section aria-labelledby="features-h" className={panel} data-testid="features">
        <h2 id="features-h" className={heading}>{programOf(partner.parts) ? PROGRAM_WORDS[programOf(partner.parts)!].name : "What customers get"}</h2>
      <p className={hint}>Only your chosen services are shown. Identity and payment security stay included.</p>
      {!programOf(partner.parts) || programOf(partner.parts) === "bank" ? <p className="mt-3 text-sm text-muted-foreground"><span className="font-medium text-foreground">Included by default:</span> Sign in, identity checks, accounts, transfers, bills and payment links.</p> : null}
      <div className="mt-3 divide-y divide-border border-t border-border">
        {PARTS.filter((p) => shows(partner.parts, p)).map((p) => <Toggle key={p} label={p === "crypto" ? "Crypto & stablecoin wallet" : PART_WORDS[p].name} hint={PART_SHORT[p]} checked onChange={(on) => flip(p, on)} />)}
        <Toggle label="Customer helper" hint={talks} checked={partner.assistant_enabled} onChange={(on) => { if (!save.isPending) save.mutate({ helper: on }); }} />
      </div>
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
