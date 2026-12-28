import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { MarketingHeader, MarketingFooter } from "./MarketingShell";
import { PUBLIC_PAGES, PRODUCT_PAGES, SOLUTION_PAGES, type MarketingKey } from "./marketing-content";
import { Cards, Demo, Reveal } from "./Home";
import { AccountsStage, IdentityStage } from "./Showcases";
import { Paths } from "./Paths";
import { CryptoStage } from "./Crypto";
import { GetPaid } from "./GetPaid";
import { Wallets } from "./Wallets";

export function MarketingPage({ pageKey }: { pageKey: MarketingKey }) {
  const page = PUBLIC_PAGES.find(p => p.key === pageKey)!;
  const product = PRODUCT_PAGES.some(p => p.key === pageKey);
  return <div className="q-site q-detail-site">
    <a className="q-skip" href="#main">Skip to content</a><MarketingHeader/>
    <main id="main">
      <section className="q-detail-hero q-dark"><div className="q-wrap"><p className="q-detail-label">{product ? "Products" : "Solutions"} / {page.name}</p><h1>{page.title.split("\n").map((line, i) => <span key={line}>{i > 0 && <br/>}{line}</span>)}</h1><p className="q-lead">{page.lead}</p><Link to="/dashboard" className="q-button q-button-white">{pageKey === "embed" ? "Connect your product" : "Get started"}<ArrowUpRight size={20}/></Link></div></section>
      {pageKey === "cards" && <Cards ask={null}/>}
      {pageKey === "payments" && <GetPaid/>}
      {pageKey === "crypto" && <CryptoStage/>}
      {(pageKey === "launch" || pageKey === "build") && <section className="q-band q-paper"><div className="q-wrap"><div className="q-detail-heading"><h2>Help comes<br/>with the product.</h2><p className="q-lead">Customers can type or speak to prepare a transfer, buy airtime or start an identity check. They review and approve each step. Your team is there when they need a person.</p></div><Demo/></div></section>}
      {pageKey === "embed" && <section className="q-band q-paper"><div className="q-wrap"><h2>Finance inside<br/>what you already run.</h2><Paths initial="embed" locked/></div></section>}
      {pageKey === "accounts" && <section className="q-band q-paper"><div className="q-wrap"><div className="q-detail-heading"><h2>From receiving<br/>to sending.</h2><p className="q-lead">Watch money arrive in a customer’s own account, then leave only after they check the name and enter their PIN.</p></div><AccountsStage/></div></section>}
      {pageKey === "identity" && <section className="q-band q-paper"><div className="q-wrap"><div className="q-detail-heading"><h2>Every check.<br/>One journey.</h2><p className="q-lead">Follow a customer from signing in to a higher level. Each step is one they finish in your product.</p></div><IdentityStage/></div></section>}
      <section className={`q-band ${pageKey === "cards" || pageKey === "crypto" ? "q-paper" : "q-dark"}`}><div className="q-wrap"><div className="q-detail-heading"><h2>{page.section}</h2><p className="q-lead">{page.intro}</p></div><div className="q-detail-rows">{page.rows.map(([title, text]) => <div className="q-everyday-row" key={title}><h3>{title}</h3><p>{text}</p></div>)}</div></div></section>
      {pageKey === "crypto" && <Wallets/>}
      <section className={`q-band q-cases ${pageKey === "cards" || pageKey === "crypto" ? "q-dark" : "q-paper"}`}><div className="q-wrap"><Reveal><h2>{page.casesTitle}</h2></Reveal><div className="q-case-list">{page.cases.map(([who, does, brings], i) => <Reveal key={who} delay={i * 110} className="q-case"><p className="q-case-who">{who}</p><h3>{does}</h3><p className="q-case-brings"><span>What it brings</span>{brings}</p></Reveal>)}</div></div></section>
      <section className="q-band q-paper q-detail-faq-band" data-joined={!(pageKey === "cards" || pageKey === "crypto")}><div className="q-wrap q-detail-faq"><h2>Worth knowing.</h2><div>{page.questions.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></div></section>
      <section className="q-band q-dark"><div className="q-wrap"><div className="q-detail-heading"><h2>{product ? "Choose what you offer." : "Choose how you start."}</h2><p className="q-lead">{product ? "The same financial services, brought together around your customers." : "Use the ready made app, build something new or connect your existing product."}</p></div><div className="q-detail-related">{(product ? SOLUTION_PAGES : PRODUCT_PAGES).map(p => <Link key={p.key} to={p.to}><h3>{p.name}<ArrowUpRight size={22}/></h3><p>{p.short}</p></Link>)}</div></div></section>
      <section className="q-band q-paper q-last"><div className="q-wrap"><h2>Make it<br/>your business.</h2><div className="q-last-row"><p className="q-lead">Start with a conversation about your customers and what you want to offer them.</p><Link to="/dashboard" className="q-button q-button-ink">Get started<ArrowUpRight size={20}/></Link></div></div></section>
    </main><MarketingFooter/>
  </div>;
}
