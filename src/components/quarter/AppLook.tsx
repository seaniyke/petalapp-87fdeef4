import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type CSSProperties } from "react";
import { ArrowUpRight, CreditCard, House, Plus, Smartphone, UserRound, Wifi, Zap } from "lucide-react";
import { quarterSaveDesign } from "@/lib/quarter-console.functions";
import { ACTIONS, CONFIRMS, DESIGN_WORDS, DOCKS, HEROES, SHAPES, SURFACES, TYPES, WELCOMES, designAttrs, nextDesign, type AppDesign } from "@/lib/quarter-app-design";

type Biz = { id: string; name: string; brand_color: string | null; on_color: string | null; brief: string | null; product_type: string | null; app_design: AppDesign | null };
const LISTS = { surface: SURFACES, hero: HEROES, actions: ACTIONS, dock: DOCKS, shape: SHAPES, type: TYPES, welcome: WELCOMES, confirm: CONFIRMS } as const;
type Part = keyof typeof LISTS;
const PARTS = Object.keys(LISTS) as Part[];
const same = (a: AppDesign | null, b: AppDesign | null) => JSON.stringify(a) === JSON.stringify(b);

/** A small still of the app's home screen in a design, drawn with the app's own styles. Nothing in it is real. */
function Still({ design, color, on, name }: { design: AppDesign | null; color: string | null; on: string | null; name: string }) {
  const tint = color ?? design?.color ?? null;
  const style = (tint ? { "--qb-brand": tint, "--qb-on-brand": color ? on ?? "#ffffff" : "#ffffff" } : {}) as CSSProperties;
  const orbs = [ArrowUpRight, Plus, Smartphone, Wifi];
  return (
    <div aria-hidden="true" className="qb qb-page mx-auto flex w-full max-w-[300px] flex-col gap-3 overflow-hidden rounded-[28px] border border-border bg-background p-4" style={style} {...designAttrs(design)} data-testid="look-still">
      <p className="truncate text-[12px] font-semibold text-muted-foreground">{name}</p>
      <section className="qb-hero">
        <p className="text-[12px] font-semibold opacity-75">Available balance</p>
        <p className="mt-2 text-[30px] font-extrabold leading-none tracking-[-0.055em]">₦248,500<span className="qb-kobo">.00</span></p>
        <div className="qb-pod mt-5"><p className="text-[13px] font-bold tracking-[0.1em]">0123456789</p></div>
      </section>
      {design?.actions === "orbs" ? (
        <section className="qb-orbs">{orbs.map((Icon, i) => <button key={i} type="button" tabIndex={-1} style={{ "--i": i } as CSSProperties}><span><Icon className="h-5 w-5" /></span><span>{["Send", "Add", "Airtime", "Data"][i]}</span></button>)}</section>
      ) : (
        <section className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3"><span className="qb-act qb-act-ink"><ArrowUpRight className="h-5 w-5" />Send</span><span className="qb-act"><Plus className="h-5 w-5" />Add</span></div>
          <div className="qb-bills" style={{ "--n": 3 } as CSSProperties}>{([["Airtime", Smartphone], ["Data", Wifi], ["Light", Zap]] as const).map(([word, Icon]) => <button key={word} type="button" tabIndex={-1}><span className="qb-ico"><Icon className="h-5 w-5" /></span>{word}</button>)}</div>
        </section>
      )}
      <nav aria-label="Sections" className="mt-1">
        <div className="qb-dock relative mx-auto grid w-full" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", "--n": 3, "--i": 0 } as CSSProperties}>
          <span className="qb-dock-on" />
          {([["Home", House], ["Cards", CreditCard], ["Me", UserRound]] as const).map(([word, Icon], i) => <button key={word} type="button" tabIndex={-1} aria-current={i === 0 ? "page" : undefined} className={`relative z-10 flex h-[50px] flex-col items-center justify-center gap-1 text-[10.5px] font-semibold ${i === 0 ? "" : "text-muted-foreground"}`}><Icon className="h-5 w-5" /><span className="qb-dock-word">{word}</span></button>)}
        </div>
      </nav>
    </div>
  );
}

/**
 * How the business's own app looks: a new look in one tap, or each part chosen by hand. Looks only; what the
 * app does, and every payment in it, is the same in every look.
 */
export function AppLook({ partner, scope, panel, heading, hint, field }: { partner: Biz; scope: { partner?: string }; panel: string; heading: string; hint: string; field: string }) {
  const queryClient = useQueryClient();
  const save = useServerFn(quarterSaveDesign);
  const [draft, setDraft] = useState<AppDesign | null>(partner.app_design);
  const [turn, setTurn] = useState(1);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = !same(draft, partner.app_design);
  const fresh = () => { setDraft(nextDesign(partner.id, partner.brief ?? "", partner.product_type, turn)); setTurn((n) => n + 1); setNote(null); };
  const set = (patch: Partial<AppDesign>) => { setDraft((d) => ({ ...(d ?? nextDesign(partner.id, partner.brief ?? "", partner.product_type, 0)), ...patch })); setNote(null); };
  async function keep() {
    setBusy(true); setNote(null);
    try {
      const r = await save({ data: { ...scope, design: draft } });
      if (r.ok) { await queryClient.invalidateQueries({ queryKey: ["quarter-console"] }); setNote({ ok: true, text: "Saved. Your app wears this look now." }); }
      else setNote({ ok: false, text: r.message ?? "The look could not be saved. Try again." });
    } catch { setNote({ ok: false, text: "The look could not be saved. Check your connection and try again." }); }
    setBusy(false);
  }
  return (
    <section aria-labelledby="look-h" className={panel} data-testid="app-look">
      <h2 id="look-h" className={heading}>Your app's look</h2>
      <p className={hint}>{draft ? "Change any part, or try a whole new look." : "Your app has the standard look. Try a look of its own."}</p>
      <div className="mt-5 grid gap-6 sm:grid-cols-[300px_minmax(0,1fr)] sm:items-start">
        <Still design={draft} color={partner.brand_color} on={partner.on_color} name={partner.name} />
        <div className="min-w-0">
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={fresh} className="inline-flex h-11 items-center justify-center rounded-md bg-foreground px-4 text-sm font-semibold text-background">Try a new look</button>
            <button type="button" disabled={busy || draft === null} onClick={() => { setDraft(null); setNote(null); }} className="inline-flex h-11 items-center justify-center rounded-md border border-border px-4 text-sm font-semibold text-foreground disabled:opacity-50">Standard look</button>
          </div>
          {draft ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {PARTS.map((part) => (
                <label key={part} className="block text-sm font-medium text-foreground">{DESIGN_WORDS[part].label}
                  <select value={draft[part]} disabled={busy} onChange={(e) => set({ [part]: e.target.value } as Partial<AppDesign>)} className={`${field} mt-1.5`}>
                    {(LISTS[part] as readonly string[]).map((o) => <option key={o} value={o}>{(DESIGN_WORDS[part].options as Record<string, string>)[o]}</option>)}
                  </select>
                </label>
              ))}
              <label className="block text-sm font-medium text-foreground">{DESIGN_WORDS.deck.label}
                <select value={draft.deck ? "on" : "off"} disabled={busy} onChange={(e) => set({ deck: e.target.value === "on" })} className={`${field} mt-1.5`}>
                  <option value="on">On</option><option value="off">Off</option>
                </select>
              </label>
            </div>
          ) : null}
          <button type="button" disabled={busy || !changed} onClick={() => { void keep(); }} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50 sm:w-auto">{busy ? "Saving" : changed ? "Save this look" : "Saved"}</button>
          {note ? <p role={note.ok ? "status" : "alert"} className="mt-3 text-sm text-muted-foreground">{note.text}</p> : null}
        </div>
      </div>
    </section>
  );
}
