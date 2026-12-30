import { useEffect, useRef, useState } from "react";
import { ArrowUp, Camera, Image as Picture, Mic, Paperclip, Plus, X } from "lucide-react";
import { FILE_ACCEPT, fileRefusal } from "@/lib/quarter-files";
import { heardText, speechListener, type Listener } from "@/lib/speech";

/** One composer for the landing page and the partner's first conversation. Speech dictates; it never submits. */
export function IdeaComposer({ value, onChange, onSubmit, files, onFiles, busy = false, label = "Describe what you want to build", submitLabel = "Start building", typed = "", onTouch, deviceNote = false, minLength = 2, short }: {
  value: string; onChange: (text: string) => void; onSubmit: () => void; files: File[]; onFiles: (files: File[]) => void;
  busy?: boolean; label?: string; submitLabel?: string; typed?: string; onTouch?: () => void; deviceNote?: boolean; minLength?: number; /** Said when something is typed but not yet enough to send. */ short?: string;
}) {
  const [canHear, setCanHear] = useState(false), [hearing, setHearing] = useState(false), [menu, setMenu] = useState(false), [note, setNote] = useState<string | null>(null);
  const ear = useRef<Listener | null>(null), box = useRef<HTMLFormElement>(null);
  const camera = useRef<HTMLInputElement>(null), photos = useRef<HTMLInputElement>(null), docs = useRef<HTMLInputElement>(null);
  useEffect(() => { setCanHear(speechListener() !== null); return () => ear.current?.abort(); }, []);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => { if (e.target instanceof Node && !box.current?.contains(e.target)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [menu]);
  function listen() {
    onTouch?.();
    if (ear.current) { ear.current.stop(); return; }
    const Make = speechListener(); if (!Make) return;
    const before = value.trim(), l = new Make();
    l.lang = "en-NG"; l.interimResults = true; l.continuous = false;
    l.onresult = (e) => onChange(`${before} ${heardText(e)}`.trim().slice(0, 600));
    const over = () => { ear.current = null; setHearing(false); };
    l.onend = over; l.onerror = () => { setNote("Speech could not be heard. You can type your idea instead."); over(); };
    ear.current = l; setHearing(true); try { l.start(); } catch { over(); }
  }
  function add(input: HTMLInputElement) {
    const next = [...files]; let refusal: string | null = null;
    for (const f of Array.from(input.files ?? [])) { if (next.some((x) => x.name === f.name && x.size === f.size)) continue; const no = fileRefusal(f, next.length); if (no) refusal = no; else next.push(f); }
    input.value = ""; onFiles(next); setNote(refusal); setMenu(false); onTouch?.();
  }
  const sources = [["Camera", Camera, camera], ["Photos", Picture, photos], ["Files", Paperclip, docs]] as const;
  function submit() { if (busy || value.trim().length < minLength) return; ear.current?.abort(); onSubmit(); }
  return <form className="q-console" ref={box} onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <div className="q-console-field">
      <label className="q-co-sr" htmlFor="quarter-product-idea">{label}</label>
      <textarea id="quarter-product-idea" rows={2} value={value} maxLength={600} autoComplete="off" placeholder={hearing ? "Listening. Say what you want to build" : typed && !value ? "" : label} onChange={(e) => onChange(e.target.value)} onFocus={onTouch} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }} />
      {typed && !value && !hearing ? <span className="q-console-typed" aria-hidden="true">{typed}<i /></span> : null}
    </div>
    {files.length > 0 && <ul className="q-console-files" aria-label="Attached">{files.map((f) => <li key={`${f.name}-${f.size}`}><Paperclip size={14} /><span>{f.name}</span><button type="button" aria-label={`Remove ${f.name}`} onClick={() => onFiles(files.filter((x) => x !== f))}><X size={14} /></button></li>)}</ul>}
    {deviceNote && files.length > 0 ? <p className="q-console-note">Kept on this device. Add these files inside your intelligence conversation; they are not sent automatically.</p> : null}
    {note && <p className="q-console-note" role="status">{note}</p>}
    {short && value.trim().length > 0 && value.trim().length < minLength ? <p className="q-console-note">{short}</p> : null}
    {/* The choices open inside the box, in line, so they never sit on top of anything else on the page. */}
    {menu && <div className="q-console-menu" role="menu" aria-label="Attach">{sources.map(([name, Icon, input]) => <button key={name} type="button" role="menuitem" onClick={() => input.current?.click()}><i><Icon size={18} strokeWidth={1.8} /></i>{name}</button>)}</div>}
    <div className="q-console-row">
      <button type="button" className="q-console-round q-console-add" aria-label={menu ? "Close" : "Attach a picture or a file"} aria-haspopup="menu" aria-expanded={menu} disabled={busy} onClick={() => setMenu(!menu)}><Plus size={22} strokeWidth={1.9} /></button>
      {canHear && <button type="button" className="q-console-round" aria-pressed={hearing} aria-label={hearing ? "Stop listening" : "Speak your idea"} disabled={busy} onClick={listen}>{hearing ? <span className="q-co-bars" aria-hidden="true"><i/><i/><i/><i/><i/></span> : <Mic size={19} />}</button>}
      <button type="submit" className="q-console-round q-console-go" data-ready={value.trim().length > 1} disabled={busy || value.trim().length < minLength} aria-label={submitLabel}><ArrowUp size={20} strokeWidth={2.5} /></button>
    </div>
    <input ref={camera} className="q-co-sr" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" onChange={(e) => add(e.currentTarget)} />
    <input ref={photos} className="q-co-sr" type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/gif" multiple tabIndex={-1} aria-hidden="true" onChange={(e) => add(e.currentTarget)} />
    <input ref={docs} className="q-co-sr" type="file" accept={FILE_ACCEPT} multiple tabIndex={-1} aria-hidden="true" onChange={(e) => add(e.currentTarget)} />
  </form>;
}
