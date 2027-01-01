import { createContext, useContext, useEffect, useRef } from "react";
import type { Detail, Figures, Stage, Tell } from "@/lib/guide-bridge";
import type { DeskPart } from "@/lib/quarter-product-desk";

/** A change the assistant was asked to prepare on the dashboard. The form it belongs to fills itself in; the owner saves. */
export type Proposal = {
  seq: number; change: "update_fee" | "request_payout" | "update_brand_color" | "update_payout_account" | "set_part" | "build_product" | "change_product" | "undo_change"; value?: string; amount?: string; fee_percent?: number;
  /** For `set_part`: which service, and whether to switch it on. The owner says yes or no in the studio. */
  part?: DeskPart; on?: boolean;
  /** For `change_product`: what the owner asked to have changed, for them to read and confirm. */
  words?: string;
};
/** `report` names the request it is about, so a form never answers for a request that went to another form. */
type Desk = { proposal: Proposal | null; report: (seq: number, stage: Stage, detail?: Detail, figures?: Figures) => void; done: (seq: number) => void };
const Ctx = createContext<Desk>({ proposal: null, report: () => undefined, done: () => undefined });
export const DeskGuideProvider = Ctx.Provider;

/**
 * For a dashboard form: `apply` runs once with a change meant for it. The returned function tells the assistant
 * what the save came to; it does nothing when the owner opened the form themselves. Leaving the form ends the request.
 */
export function useProposal(changes: readonly Proposal["change"][], apply: (p: Proposal) => void): Tell {
  const { proposal, report, done } = useContext(Ctx);
  const mine = useRef<number | null>(null), looked = useRef(0);
  const applyNow = useRef(apply); applyNow.current = apply;
  const wanted = changes.join(",");
  useEffect(() => {
    if (!proposal || looked.current === proposal.seq) return;
    // A newer request for another form: this form's own request is over.
    if (!wanted.split(",").includes(proposal.change)) { mine.current = null; return; }
    looked.current = proposal.seq; mine.current = proposal.seq;
    applyNow.current(proposal);
  }, [proposal, wanted]);
  // Leaving the form ends the request. Checked a moment later, so a form that is only being redrawn is not counted as left.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; const seq = mine.current; if (seq !== null) window.setTimeout(() => { if (!here.current) done(seq); }, 0); };
  }, [done]);
  return (stage, detail, figures) => { const seq = mine.current; if (seq === null) return; report(seq, stage, detail, figures); if (stage === "completed") mine.current = null; };
}

/** What the mic card on the first screen can ask of the helper: listen and speak, or open for typing. */
export type DeskTalk = {
  talk: () => void; chat: (start?: string) => void; ask: (question: string) => boolean;
  /** This business's own co-founder, when it has one: what to call them, how to open them, and what the customer helper did lately. */
  /** True while this business's own conversation is being connected, so the first screen waits instead of guessing. */
  opening: boolean;
  /** The first screen hands over the place where the live conversation is drawn; null takes it back. */
  dock: (place: HTMLElement | null) => void;
  cofounder: { name: string; open: () => void; /** Opens the whole Custard AI workspace, full width. */ workspace: () => void; activity: { conversations_week: number; conversations_month: number; open_cases: number; follow_ups: number } | null } | null;
};
const noDock = () => undefined;
const TalkCtx = createContext<DeskTalk>({ talk: () => undefined, chat: () => undefined, ask: () => false, opening: false, dock: noDock, cofounder: null });
export const DeskTalkProvider = TalkCtx.Provider;
export const useDeskTalk = () => useContext(TalkCtx);
