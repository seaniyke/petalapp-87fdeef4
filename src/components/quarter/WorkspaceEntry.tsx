import { ArrowUpRight, Mic } from "lucide-react";

/** One entry for the conversation and workspace; setup keeps its compact view. */
export function WorkspaceEntry({ name, compact, open, workspace }: { name: string; compact: boolean; open: () => void; workspace: () => void }) {
  return (
    <button type="button" className={compact ? "qs-chief qs-soft" : "qs-chief"} onClick={compact ? open : workspace} data-testid="open-cofounder">
      <i aria-hidden="true"><Mic size={18} /></i>
      <span><b>Ask or talk</b><small>{compact ? `${name}, your business intelligence` : "Chat, voice and your workspace"}</small></span>
      <ArrowUpRight size={18} aria-hidden="true" />
    </button>
  );
}