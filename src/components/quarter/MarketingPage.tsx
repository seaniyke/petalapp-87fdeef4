import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { MarketingHeader, MarketingFooter } from "./MarketingShell";
import { usePublicGuide } from "./public-guide";
import { PRODUCT_PAGES, SOLUTION_PAGES, type MarketingKey } from "./marketing-content";
import { Cards, Demo, Reveal } from "./Home";
import { AccountsStage, IdentityStage } from "./Showcases";
import { BuildStage, EmbedStage, LaunchStage } from "./ProductStages";
import { CryptoStage } from "./Crypto";
import { GetPaid } from "./GetPaid";
import { Wallets } from "./Wallets";
import { RewardsStage } from "./RewardsStage";

function Lines({ text }: { text: string }) {
  return <>{text.split("\n").map((line, i) => <span key={line}>{i > 0 && <br/>}{line}</span>)}</>;
}

export function MarketingPage({ pageKey }: { pageKey: MarketingKey }) {
  usePublicGuide();
  const productPage = PRODUCT_PAGES.find(p => p.key === pageKey);
  if (productPage) return <div className="q-site q-detail-site">
    <a className="q-skip" href="#main">Skip to content</a><MarketingHeader/>
    <main id="main">
      <section className="q-prod-hero q-dark">
        <div className="q-prod-sky" aria-hidden="true"><i/></div>
        <div className="q-wrap">
          <p className="q-detail-label">Products / {productPage.name}</p>
          <h1><Lines text={productPage.title}/></h1>
          <p className="q-lead">{productPage.lead}</p>
          <div className="q-prod-actions">
            <Link to="/dashboard" className="q-button q-button-white">{pageKey === "embed" ? "Connect your product" : "Get started"}<ArrowUpRight size={20}/></Link>
            <a href="#showcase" className="q-button q-button-line">See how it works</a>
          </div>
          <div className="q-prod-highlights">
            {productPage.highlights.map(([head, copy]) => <div key={head}><strong>{head}</strong><p>{copy}</p></div>)}
          </div>
        </div>
      </section>
      <section id="showcase" className="q-band q-paper">
        <div className="q-wrap">
          <div className="q-detail-heading"><h2><Lines text={productPage.showcaseTitle}/></h2><p className="q-lead">{productPage.showcaseLead}</p></div>
          {pageKey === "launch" && <LaunchStage/>}
          {pageKey === "build" && <BuildStage/>}
          {pageKey === "embed" && <EmbedStage/>}
        </div>
      </section>
      {"rows" in productPage && <section className="q-band q-dark">
        <div className="q-wrap">
          <div className="q-detail-heading"><h2>{productPage.section}</h2><p className="q-lead">{productPage.intro}</p></div>
          <div className="q-prod-pillars">{productPage.rows.map(([title, text], i) => <Reveal key={title} delay={i * 90} className="q-prod-pillar"><h3>{title}</h3><p>{text}</p></Reveal>)}</div>
        </div>
      </section>}
      <section className="q-band q-paper">
        <div className="q-wrap">
          <Reveal><h2>{productPage.stepsTitle}</h2></Reveal>
          <ol className="q-prod-steps">{productPage.steps.map(([title, text], i) => <Reveal key={title} delay={i * 90} className="q-prod-step"><span>Step {i + 1}</span><h3>{title}</h3><p>{text}</p></Reveal>)}</ol>
        </div>
      </section>
      <section className="q-band q-dark q-cases">
        <div className="q-wrap">
          <Reveal><h2>{productPage.casesTitle}</h2></Reveal>
          <div className="q-case-list">{productPage.cases.map(([who, does, brings], i) => <Reveal key={who} delay={i * 110} className="q-case"><p className="q-case-who">{who}</p><h3>{does}</h3><p className="q-case-brings"><span>What it brings</span>{brings}</p></Reveal>)}</div>
        </div>
      </section>
      {(pageKey === "launch" || pageKey === "build") && <section className="q-band q-paper">
        <div className="q-wrap">
          <div className="q-detail-heading"><h2>Customer help<br/>comes built in.</h2><p className="q-lead">Once your customers are inside your app, they can type or speak to prepare a transfer, buy airtime or start an identity check. They review and approve each step, and your team can step in anytime.</p></div>
          <Demo/>
        </div>
      </section>}
      {pageKey === "embed" && <section className="q-band q-paper">
        <div className="q-wrap q-embed-support">
          <h2>Support on the pages<br/>Quarter hosts for you.</h2>
          <p className="q-lead">Keep your own customer experience in your app, and switch on Quarter’s customer helper on hosted screens such as identity checks whenever you want extra guidance for users.</p>
        </div>
      </section>}
      <section className="q-band q-paper q-detail-faq-band" data-joined="true">
        <div className="q-wrap q-detail-faq"><h2>Worth knowing.</h2><div>{productPage.questions.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></div>
      </section>
      <section className="q-band q-dark">
        <div className="q-wrap">
          <div className="q-detail-heading"><h2>Choose what you offer.</h2><p className="q-lead">The same regulated financial services, brought together around your customers.</p></div>
          <div className="q-detail-related">{SOLUTION_PAGES.map(p => <Link key={p.key} to={p.to}><h3>{p.name}<ArrowUpRight size={22}/></h3><p>{p.short}</p></Link>)}</div>
        </div>
      </section>
      <section className="q-band q-paper q-last"><div className="q-wrap"><h2>Make it<br/>your business.</h2><div className="q-last-row"><p className="q-lead">Start with a conversation about your customers and what you want to offer them.</p><Link to="/dashboard" className="q-button q-button-ink">Get started<ArrowUpRight size={20}/></Link></div></div></section>
    </main><MarketingFooter/>
  </div>;

  const page = SOLUTION_PAGES.find(p => p.key === pageKey) ?? SOLUTION_PAGES[0];
  return <div className="q-site q-detail-site">
    <a className="q-skip" href="#main">Skip to content</a><MarketingHeader/>
    <main id="main">
      <section className="q-detail-hero q-dark"><div className="q-wrap"><p className="q-detail-label">Solutions / {page.name}</p><h1><Lines text={page.title}/></h1><p className="q-lead">{page.lead}</p><Link to="/dashboard" className="q-button q-button-white">Get started<ArrowUpRight size={20}/></Link></div></section>
      {pageKey === "cards" && <Cards ask={null}/>}
      {pageKey === "payments" && <GetPaid/>}
      {pageKey === "rewards" && <RewardsStage/>}
      {pageKey === "crypto" && <CryptoStage/>}
      {pageKey === "accounts" && <section className="q-band q-paper"><div className="q-wrap"><div className="q-detail-heading"><h2>From receiving<br/>to sending.</h2><p className="q-lead">Watch money arrive in a customer’s own account, then leave only after they check the name and enter their PIN.</p></div><AccountsStage/></div></section>}
      {pageKey === "identity" && <section className="q-band q-paper"><div className="q-wrap"><div className="q-detail-heading"><h2>Every check.<br/>One journey.</h2><p className="q-lead">Follow a customer from signing in to a higher level. Each step is one they finish in your product.</p></div><IdentityStage/></div></section>}
      <section className={`q-band ${pageKey === "cards" || pageKey === "crypto" ? "q-paper" : "q-dark"}`}><div className="q-wrap"><div className="q-detail-heading"><h2>{page.section}</h2><p className="q-lead">{page.intro}</p></div><div className="q-detail-rows">{page.rows.map(([title, text]) => <div className="q-everyday-row" key={title}><h3>{title}</h3><p>{text}</p></div>)}</div></div></section>
      {pageKey === "crypto" && <Wallets/>}
      <section className={`q-band q-cases ${pageKey === "cards" || pageKey === "crypto" ? "q-dark" : "q-paper"}`}><div className="q-wrap"><Reveal><h2>{page.casesTitle}</h2></Reveal><div className="q-case-list">{page.cases.map(([who, does, brings], i) => <Reveal key={who} delay={i * 110} className="q-case"><p className="q-case-who">{who}</p><h3>{does}</h3><p className="q-case-brings"><span>What it brings</span>{brings}</p></Reveal>)}</div></div></section>
      <section className="q-band q-paper q-detail-faq-band" data-joined={!(pageKey === "cards" || pageKey === "crypto")}><div className="q-wrap q-detail-faq"><h2>Worth knowing.</h2><div>{page.questions.map(([question, answer]) => <details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></div></section>
      <section className="q-band q-dark"><div className="q-wrap"><div className="q-detail-heading"><h2>Choose how you start.</h2><p className="q-lead">Use the ready made app, build something new or connect your existing product.</p></div><div className="q-detail-related">{PRODUCT_PAGES.map(p => <Link key={p.key} to={p.to}><h3>{p.name}<ArrowUpRight size={22}/></h3><p>{p.short}</p></Link>)}</div></div></section>
      <section className="q-band q-paper q-last"><div className="q-wrap"><h2>Make it<br/>your business.</h2><div className="q-last-row"><p className="q-lead">Start with a conversation about your customers and what you want to offer them.</p><Link to="/dashboard" className="q-button q-button-ink">Get started<ArrowUpRight size={20}/></Link></div></div></section>
    </main><MarketingFooter/>
  </div>;
}
