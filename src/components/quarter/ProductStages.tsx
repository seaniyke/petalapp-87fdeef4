import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowUpRight, Check, Globe, Layers, Lock, MessageSquare } from "lucide-react";
import { reducedMotion } from "./Home";
import appHome from "@/assets/quarter-app-home-screen.png.asset.json";
import appSend from "@/assets/quarter-app-send-screen.png.asset.json";
import appBills from "@/assets/quarter-app-bills-screen.png.asset.json";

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

const APP_SCREENS = [
  { name: "Your app", note: "Balances, everyday payments and activity in one place.", image: appHome, alt: "Actual Quarter standalone app home screen in practice mode" },
  { name: "Send money", note: "Customers choose their bank and check the recipient before paying.", image: appSend, alt: "Actual Quarter standalone app transfer screen in practice mode" },
  { name: "Everyday bills", note: "Airtime and other everyday payments inside the same app.", image: appBills, alt: "Actual Quarter standalone app airtime screen in practice mode" },
] as const;

/** Photographs of the real standalone app with an example practice customer. */
export function LaunchStage() {
  const [index, setIndex] = useState(0);
  const screen = APP_SCREENS[index] ?? APP_SCREENS[0];
  return <div className="q-prod-stage">
    <div>
      <div className="q-stage-nav" role="tablist" aria-label="Standalone app screens">
        {APP_SCREENS.map((item, i) => <button key={item.name} type="button" role="tab" aria-selected={i === index} aria-controls="launch-app-screen" className="q-stage-tab" onClick={() => setIndex(i)}>
          <span className="q-stage-tab-top"><strong>{item.name}</strong></span>
          <span className="q-stage-tab-copy">{item.note}</span>
        </button>)}
      </div>
      <p className="q-app-caption">Photographed from the real app in practice mode. Your own name, logo, colours and domain replace the example business shown.</p>
    </div>
    <div className="q-app-photo-stage" id="launch-app-screen" role="tabpanel" aria-label={screen.name}>
      <img src={screen.image.url} alt={screen.alt} width={430} height={932} loading="lazy" className="q-app-photo" />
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
      <div className="q-build-duo" key={item.id}>
        <div className="q-build-site">
          <div className="q-build-bar"><Globe size={12}/><span>{item.site}</span><em>Reviewed on phone & desktop</em></div>
          <div className="q-build-site-body">
            <span className="q-build-mark"><b>{item.appMark}</b>{item.appName}</span>
            <h4>{item.siteTitle}</h4>
            <span className="q-build-btn">{item.siteCta}<ArrowUpRight size={14}/></span>
            <div className="q-build-tags">{item.tags.map(t => <span key={t}><Check size={12} strokeWidth={3}/>{t}</span>)}</div>
          </div>
        </div>
        <figure className="q-build-app-photo">
          <img src={appHome.url} alt="Actual standalone app home screen with an example practice customer" width={430} height={932} loading="lazy" />
          <figcaption>The real financial app. Practice screen shown; your business has its own branding.</figcaption>
        </figure>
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