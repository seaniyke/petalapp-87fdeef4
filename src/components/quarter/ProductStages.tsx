import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight, Bell, Check, CreditCard, Globe, Layers, Lock, MessageSquare, Send, ShieldCheck, Smartphone } from "lucide-react";
import { reducedMotion } from "./Home";

const CYCLE_MS = 4800;

function useCycle(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => { if (!reducedMotion()) setAuto(true); }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(Boolean(e?.isIntersecting)), { threshold: .25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const running = auto && seen;
  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => setIndex(i => (i + 1) % count), CYCLE_MS);
    return () => clearTimeout(id);
  }, [running, index, count]);
  const pick = (i: number) => { setIndex(i); setAuto(false); };
  return { ref, index, running, pick };
}

const BRANDS = [
  { id: "kora", name: "Kora Finance", mark: "KF", domain: "app.korafinance.ng", tone: "indigo", customer: "Ada Okonkwo", balance: "₦482,500", kobo: ".00", card: "Kora Virtual", note: "Naira account · Verified", rows: [["Chidi Okafor", "Transfer in", "+ ₦185,000"], ["Airtime", "Bill payment", "− ₦5,000"], ["Card spend", "Online purchase", "− ₦32,400"]] },
  { id: "sabi", name: "Sabi Wallet", mark: "SW", domain: "app.sabiwallet.ng", tone: "plum", customer: "Tunde Bakare", balance: "₦915,200", kobo: ".40", card: "Sabi Card", note: "Naira & crypto · Verified", rows: [["USDT to Naira", "Exchange", "+ ₦640,000"], ["Amaka Eze", "Transfer out", "− ₦45,000"], ["Electricity", "Bill payment", "− ₦18,000"]] },
  { id: "tala", name: "Tala Pay", mark: "TP", domain: "app.talapay.ng", tone: "slate", customer: "Zainab Musa", balance: "₦1,240,000", kobo: ".00", card: "Tala Naira", note: "Naira & dollars · Full", rows: [["Northwind Studio", "Dollar payout", "+ ₦780,000"], ["Team transfer", "In app", "− ₦120,000"], ["Data bundle", "Bill payment", "− ₦10,000"]] },
] as const;

/** Interactive preview of the ready made financial app dressed in a business's own brand. */
export function LaunchStage() {
  const { ref, index, running, pick } = useCycle(BRANDS.length);
  const b = BRANDS[index] ?? BRANDS[0];
  return <div className="q-prod-stage" ref={ref}>
    <div className="q-stage-nav" role="tablist" aria-label="Example business brands">
      {BRANDS.map((item, i) => <button key={item.id} type="button" role="tab" aria-selected={i === index} className="q-stage-tab" onClick={() => pick(i)}>
        <span className="q-stage-tab-top"><strong>{item.name}</strong><small>{item.domain}</small></span>
        <span className="q-stage-tab-copy">{item.note}</span>
        <i className="q-demo-bar" aria-hidden="true">{i === index && <b key={`${index}-${running}`} data-running={running} style={{ animationDuration: `${CYCLE_MS}ms` }}/>}</i>
      </button>)}
    </div>
    <div className="q-launch-canvas" data-tone={b.tone} role="img" aria-label={`${b.name} financial app running on ${b.domain}`}>
      <div className="q-launch-bar" aria-hidden="true"><Lock size={12} strokeWidth={2.4}/><span>{b.domain}</span></div>
      <div className="q-launch-phone" key={b.id} aria-hidden="true">
        <div className="q-launch-head">
          <span className="q-launch-brand"><b>{b.mark}</b><span><strong>{b.name}</strong><small>{b.customer}</small></span></span>
          <span className="q-launch-bell"><Bell size={15}/></span>
        </div>
        <div className="q-launch-hero">
          <small>{b.note}</small>
          <p>{b.balance}<span>{b.kobo}</span></p>
          <div className="q-launch-acts"><span><Send size={13}/>Send</span><span><ArrowUpRight size={13}/>Add money</span><span><CreditCard size={13}/>{b.card}</span></div>
        </div>
        <div className="q-launch-feed">
          <div className="q-launch-feed-head"><span>Recent activity</span><small>Live in your name</small></div>
          {b.rows.map(([who, sub, amt], i) => <div className="q-launch-row" key={who} style={{ "--i": i } as CSSProperties}>
            <i>{who.slice(0, 1)}</i><span><b>{who}</b><small>{sub}</small></span><em>{amt}</em>
          </div>)}
        </div>
      </div>
    </div>
  </div>;
}

const BUILDS = [
  { id: "freelance", tab: "Freelancer product", line: "Receive dollars from abroad and withdraw in naira.", prompt: "A financial product for Nigerian freelancers paid by clients abroad", site: "nomadpay.ng", siteTitle: "Get paid from anywhere. Spend in naira.", siteCta: "Open your account", appName: "NomadPay", appMark: "NP", appBal: "$1,450.00", appSub: "Ready to withdraw to your naira account", tags: ["Dollar accounts", "Naira payouts", "Identity checks"] },
  { id: "schools", tab: "School fees service", line: "Branded payment links with automatic school shares.", prompt: "A trusted school fees site where parents pay by transfer and each school receives its share", site: "termpay.ng", siteTitle: "Term fees settled in one transfer.", siteCta: "Pay school fees", appName: "TermPay", appMark: "TP", appBal: "₦4,850,000", appSub: "Shared automatically across 12 schools", tags: ["Payment links", "Revenue splits", "Seller payouts"] },
  { id: "riders", tab: "Rider earnings app", line: "Accounts, transfers and airtime built around a delivery fleet.", prompt: "A website and financial app where delivery riders receive pay, send home and buy airtime", site: "fleetpay.ng", siteTitle: "Your earnings. Ready the moment you finish.", siteCta: "Open rider app", appName: "FleetPay", appMark: "FP", appBal: "₦128,400", appSub: "Named account with instant airtime & transfers", tags: ["Named accounts", "Everyday bills", "Naira cards"] },
] as const;

/** Interactive preview of an idea becoming a tailored website linked to its financial app. */
export function BuildStage() {
  const { ref, index, running, pick } = useCycle(BUILDS.length);
  const item = BUILDS[index] ?? BUILDS[0];
  return <div className="q-prod-stage" ref={ref}>
    <div className="q-stage-nav" role="tablist" aria-label="Example built products">
      {BUILDS.map((x, i) => <button key={x.id} type="button" role="tab" aria-selected={i === index} className="q-stage-tab" onClick={() => pick(i)}>
        <span className="q-stage-tab-top"><strong>{x.tab}</strong><small>{x.site}</small></span>
        <span className="q-stage-tab-copy">{x.line}</span>
        <i className="q-demo-bar" aria-hidden="true">{i === index && <b key={`${index}-${running}`} data-running={running} style={{ animationDuration: `${CYCLE_MS}ms` }}/>}</i>
      </button>)}
    </div>
    <div className="q-build-canvas" role="img" aria-label={`${item.appName} website at ${item.site} connected to its financial app`}>
      <div className="q-build-prompt" key={`p-${item.id}`} aria-hidden="true"><MessageSquare size={15}/><span>{item.prompt}</span></div>
      <div className="q-build-duo" key={item.id} aria-hidden="true">
        <div className="q-build-site">
          <div className="q-build-bar"><Globe size={12}/><span>{item.site}</span><em>Reviewed on phone & desktop</em></div>
          <div className="q-build-site-body">
            <span className="q-build-mark"><b>{item.appMark}</b>{item.appName}</span>
            <h4>{item.siteTitle}</h4>
            <span className="q-build-btn">{item.siteCta}<ArrowUpRight size={14}/></span>
            <div className="q-build-tags">{item.tags.map(t => <span key={t}><Check size={12} strokeWidth={3}/>{t}</span>)}</div>
          </div>
        </div>
        <div className="q-build-app">
          <div className="q-build-app-top"><Smartphone size={13}/><span>Connected financial app</span></div>
          <div className="q-build-app-card">
            <small>{item.appName} account</small>
            <strong>{item.appBal}</strong>
            <p>{item.appSub}</p>
          </div>
          <div className="q-build-app-foot"><ShieldCheck size={14}/><span>Accounts & payments stay in the app</span></div>
        </div>
      </div>
    </div>
  </div>;
}

const EMBEDS = [
  { id: "market", tab: "Marketplace", line: "Collect each order once and share it with sellers.", host: "lagoscraft.com/checkout", surface: "Order #4821 · Checkout", total: "₦120,000", items: [["Paid by customer", "Transfer confirmed", "₦120,000"], ["Seller share", "Held then paid out", "₦108,000"], ["Your revenue", "Kept automatically", "₦12,000"]], modules: ["Payment links", "Revenue splits", "Seller payouts"] },
  { id: "accounting", tab: "Accounting software", line: "Turn every invoice into a branded transfer page.", host: "ledgerhq.ng/invoices/204", surface: "Invoice #204 · Due today", total: "₦450,000", items: [["Invoice link", "Branded with your name", "₦450,000"], ["Transfer status", "Matched to invoice", "Confirmed"], ["Your pricing", "Added on top", "Kept by you"]], modules: ["Branded links", "Named accounts", "Transfers"] },
  { id: "delivery", tab: "Delivery platform", line: "Give riders accounts, payouts and everyday bills.", host: "swiftdrop.ng/riders", surface: "Rider wallet · Inside your app", total: "₦86,500", items: [["Weekly earnings", "Credited to rider", "+ ₦86,500"], ["Airtime bought", "Shared commission", "₦3,000"], ["Bank transfer", "Approved with PIN", "₦40,000"]], modules: ["Named accounts", "Bills & airtime", "Identity checks"] },
] as const;

/** Interactive preview of Quarter financial services operating inside an existing product. */
export function EmbedStage() {
  const { ref, index, running, pick } = useCycle(EMBEDS.length);
  const item = EMBEDS[index] ?? EMBEDS[0];
  return <div className="q-prod-stage" ref={ref}>
    <div className="q-stage-nav" role="tablist" aria-label="Example products embedding Quarter">
      {EMBEDS.map((x, i) => <button key={x.id} type="button" role="tab" aria-selected={i === index} className="q-stage-tab" onClick={() => pick(i)}>
        <span className="q-stage-tab-top"><strong>{x.tab}</strong><small>{x.host}</small></span>
        <span className="q-stage-tab-copy">{x.line}</span>
        <i className="q-demo-bar" aria-hidden="true">{i === index && <b key={`${index}-${running}`} data-running={running} style={{ animationDuration: `${CYCLE_MS}ms` }}/>}</i>
      </button>)}
    </div>
    <div className="q-embed-canvas" role="img" aria-label={`${item.tab} embedding Quarter financial services at ${item.host}`}>
      <div className="q-build-bar" aria-hidden="true"><Lock size={12}/><span>{item.host}</span><em>Your existing product</em></div>
      <div className="q-embed-body" key={item.id} aria-hidden="true">
        <div className="q-embed-top">
          <span><small>{item.surface}</small><strong>{item.total}</strong></span>
          <span className="q-embed-badge"><Layers size={14}/>Powered inside your flow</span>
        </div>
        <div className="q-embed-rows">
          {item.items.map(([label, note, val], i) => <div className="q-embed-row" key={label} style={{ "--i": i } as CSSProperties}>
            <span><b>{label}</b><small>{note}</small></span><strong>{val}</strong>
          </div>)}
        </div>
        <div className="q-embed-foot">
          {item.modules.map(m => <span key={m}><Check size={12} strokeWidth={3}/>{m}</span>)}
        </div>
      </div>
    </div>
  </div>;
}