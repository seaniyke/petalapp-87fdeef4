import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { quarterStudioSave } from "@/lib/quarter-console.functions";
import { PARTS, PART_WORDS, shows, type Part } from "@/lib/quarter-plan";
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
      <h2 id="features-h" className={heading}>What customers get</h2>
      <p className={hint}>Accounts, transfers, bills and identity are always on.</p>
      <div className="mt-3 divide-y divide-border border-t border-border">
        {PARTS.map((p) => <Toggle key={p} label={PART_WORDS[p].name} hint={PART_SHORT[p]} checked={shows(partner.parts, p)} onChange={(on) => flip(p, on)} />)}
        <Toggle label="Customer helper" hint={talks} checked={partner.assistant_enabled} onChange={(on) => { if (!save.isPending) save.mutate({ helper: on }); }} />
      </div>
    </section>
  );
}
