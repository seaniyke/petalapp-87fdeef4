import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { Logo } from "./brand";
import { PRODUCT_PAGES, SOLUTION_PAGES } from "./marketing-content";
import { useReceptionist } from "./public-guide";

export function MarketingHeader() {
  const [menu, setMenu] = useState(false);
  /** The one group pulled open in the phone menu; both start closed. */
  const [open, setOpen] = useState<string | null>(null);
  const header = useRef<HTMLElement>(null);
  // Every public page carries Quarter's receptionist.
  useReceptionist();
  useEffect(() => {
    const close = () => { setMenu(false); setOpen(null); header.current?.querySelectorAll("details[open]").forEach(el => el.removeAttribute("open")); };
    const outside = (e: PointerEvent) => { if (!header.current?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { close(); header.current?.querySelector<HTMLButtonElement>(".q-menu")?.focus(); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, []);
  const groups = [{ name: "Products", pages: PRODUCT_PAGES }, { name: "Solutions", pages: SOLUTION_PAGES }];
  const close = () => { setMenu(false); setOpen(null); header.current?.querySelectorAll("details").forEach(el => el.removeAttribute("open")); };
  return <header className="q-header" ref={header}>
    <Link to="/quarter" className="q-plate q-plate-logo" aria-label="Quarter home" onClick={close}><Logo tone="white"/></Link>
    <div className="q-plate q-plate-actions">
      <nav className="q-nav" aria-label="Main">{groups.map(group => <details className="q-nav-group" key={group.name} onToggle={e => { if (e.currentTarget.open) header.current?.querySelectorAll("details").forEach(el => { if (el !== e.currentTarget) el.removeAttribute("open"); }); }}>
        <summary>{group.name}<ChevronDown size={14}/></summary><div className="q-nav-panel">{group.pages.map(p => <Link key={p.key} to={p.to} onClick={close}><strong>{p.name}</strong><span>{p.short}</span></Link>)}</div>
      </details>)}</nav>
      <Link to="/dashboard" search={{ mode: "signin" }} className="q-signin">Sign in</Link><Link to="/dashboard" className="q-button q-button-white q-header-launch">Start building</Link>
      <button type="button" className="q-menu" aria-label={menu ? "Close menu" : "Open menu"} aria-expanded={menu} aria-controls="q-mobile-menu" onClick={() => { setMenu(!menu); setOpen(null); }}><i/><i/></button>
    </div>
    {menu && <nav className="q-drawer q-grouped-drawer" id="q-mobile-menu" aria-label="Menu">
      {groups.map(group => { const on = open === group.name; const id = `q-menu-${group.name.toLowerCase()}`; return <div className="q-fold" key={group.name} data-open={on}>
        <button type="button" className="q-fold-head" aria-expanded={on} aria-controls={id} onClick={() => setOpen(on ? null : group.name)}>{group.name}<ChevronDown size={20}/></button>
        <div className="q-fold-body" id={id} inert={!on}><div>{group.pages.map(p => <Link key={p.key} to={p.to} onClick={close}><strong>{p.name}</strong><span>{p.short}</span></Link>)}</div></div>
      </div>; })}
      <Link to="/dashboard" search={{ mode: "signin" }} className="q-fold-signin" onClick={close}>Sign in<ArrowUpRight size={18}/></Link>
    </nav>}
  </header>;
}
export function MarketingFooter() {
  return <footer className="q-footer q-dark"><div className="q-wrap">
    <div className="q-footer-top"><Link to="/quarter" aria-label="Quarter home"><Logo tone="white"/></Link><Link to="/dashboard" className="q-text-link">Business dashboard <ArrowUpRight size={18}/></Link></div>
    <div className="q-footer-groups">{[{ name: "Products", pages: PRODUCT_PAGES }, { name: "Solutions", pages: SOLUTION_PAGES }].map(group => <div key={group.name}><h3>{group.name}</h3>{group.pages.map(p => <Link key={p.key} to={p.to}>{p.name}</Link>)}</div>)}</div>
    <div className="q-footer-bottom"><span>© 2026 HashIT App Limited</span><span className="q-footer-legal"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></span></div>
    <p className="q-footer-note">Quarter is a financial technology company, not a bank. Quarter does not itself hold a banking or payments licence. Accounts, cards, payments and crypto offered through Quarter are provided by licensed, regulated financial institutions that Quarter works with.</p>
  </div></footer>;
}
