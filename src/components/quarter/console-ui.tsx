import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";

/** Copies text and briefly says so on the button itself. */
export function CopyButton({ text, label = "Copy", done = "Copied", className }: { text: string; label?: string; done?: string; className: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); setFailed(false); window.setTimeout(() => setCopied(false), 2200); }
    catch { setFailed(true); }
  }
  return (
    <button type="button" className={className} onClick={() => { void copy(); }}>
      {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      <span className="ml-2" aria-live="polite">{failed ? "Select and copy it yourself" : copied ? done : label}</span>
    </button>
  );
}

/** A copy-ready block of code. */
export function Code({ label, code }: { label: string; code: string }) {
  return (
    <figure className="mt-3 overflow-hidden rounded-xl bg-muted">
      <figcaption className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 pt-3">
        <span className="truncate text-xs text-muted-foreground">{label}</span>
        <CopyButton text={code} className="inline-flex shrink-0 items-center text-xs font-semibold text-foreground" />
      </figcaption>
      <pre className="overflow-x-auto px-4 pb-4 pt-2 font-mono text-xs leading-relaxed text-foreground"><code>{code}</code></pre>
    </figure>
  );
}

/** One closed row that opens to show its details. */
export function More({ title, hint, children, open, id }: { title: string; hint?: string; children: ReactNode; open?: boolean; id?: string }) {
  return (
    <details className="qd-more group scroll-mt-24" {...(id ? { id } : {})} {...(open ? { open: true } : {})}>
      <summary>
        <span className="min-w-0">
          <span className="block font-semibold text-foreground">{title}</span>
          {hint ? <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span> : null}
        </span>
        <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className="pb-5">{children}</div>
    </details>
  );
}

/** An on/off row: the label and one line about it on the left, the switch on the right. */
export function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">{label}</span>
        {hint ? <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span> : null}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="qd-switch" />
    </label>
  );
}
