import { Link } from "@tanstack/react-router";
import { Logo } from "./brand";

/** The company behind Quarter and the one address for questions; shared by both legal pages. */
export const COMPANY = "HashIT App Limited";
export const CONTACT = "hello@usequarter.com";
export const UPDATED = "17 December 2026";

type Block = string | string[];
export type LegalSection = { title: string; body: Block[] };

/** One legal page: plain numbered sections, readable on a phone, with the other page one tap away. */
export function LegalPage({ title, lead, sections, other }: { title: string; lead: string; sections: LegalSection[]; other: { to: "/privacy" | "/terms"; label: string } }) {
  return (
    <div className="q-site q-paper q-legal">
      <header className="q-legal-head">
        <Link to="/" aria-label="Quarter home"><Logo tone="ink" /></Link>
        <Link to="/dashboard" className="q-button q-button-ink q-header-launch">Get started</Link>
      </header>
      <main className="q-legal-main">
        <p className="q-legal-date">Last updated {UPDATED}</p>
        <h1>{title}</h1>
        <p className="q-legal-lead">{lead}</p>
        {sections.map((s, i) => (
          <section key={s.title} aria-labelledby={`s${i + 1}`}>
            <h2 id={`s${i + 1}`}>{i + 1}. {s.title}</h2>
            {s.body.map((b, j) => (typeof b === "string" ? <p key={j}>{b}</p> : <ul key={j}>{b.map((x) => <li key={x}>{x}</li>)}</ul>))}
          </section>
        ))}
        <section aria-labelledby="contact">
          <h2 id="contact">{sections.length + 1}. Contact</h2>
          <p>{COMPANY}, doing business as Quarter, is a company registered in Enugu State, Nigeria. Write to us at <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
        </section>
      </main>
      <footer className="q-legal-foot">
        <span>© 2026 {COMPANY}</span>
        <span><Link to={other.to}>{other.label}</Link><Link to="/">Home</Link></span>
      </footer>
    </div>
  );
}

export const PRIVACY: LegalSection[] = [
  { title: "Who we are", body: [
    `Quarter is a service of ${COMPANY}, a company registered in Enugu State, Nigeria ("Quarter", "we"). Quarter lets a business offer banking, cards, bill payments, crypto and customer support under its own name.`,
    "Quarter is a technology company, not a bank. Accounts, cards and other regulated services are provided by licensed financial institutions we work with.",
  ] },
  { title: "Who this policy covers", body: [[
    "Visitors to usequarter.com.",
    "Businesses that sign up for a Quarter dashboard.",
    "Customers who open or use an account with a business that runs on Quarter.",
  ],
    "If you are a customer of a business that runs on Quarter, that business decides why your information is used and is your first point of contact. We handle your information for that business and for the licensed institutions that provide your account.",
  ] },
  { title: "What we collect", body: [
    "From businesses:", [
      "The email address you sign in with and, if you use Google sign-in, your name, email address and profile picture from Google.",
      "Your business name, logo, colours, web addresses and the bank account your earnings are paid to.",
      "The prices you set and the settings you choose.",
    ],
    "From customers of a business:", [
      "Your name, email address, phone number, date of birth and address.",
      "Your BVN or NIN, which is passed to the licensed institution to confirm who you are. We keep the result of that check, not the number.",
      "Identity documents and a selfie when a higher account level needs them. These are handled by our identity verification provider.",
      "Your account numbers, balances, transfers, bill payments, card activity and crypto orders.",
      "Card details are held by the card issuer. We keep only the last digits of a card number.",
      "Your 4-digit PIN, kept only in a scrambled form that we cannot read back.",
    ],
    "From everyone:", [
      "Questions you type or speak to an assistant on our pages. Spoken words are turned into text by your own browser. Assistants are never given a PIN, BVN, NIN or full card number.",
      "Basic information about your visit, described under Cookies and analytics below.",
    ],
  ] },
  { title: "How we use it", body: [[
    "To open and run accounts, cards and payments, and to show you what happened.",
    "To confirm identity and meet anti-fraud and anti-money-laundering rules.",
    "To send sign-in codes, receipts and notices about your account.",
    "To answer questions and give support, including through AI assistants.",
    "To work out fees, earnings and what each business is owed.",
    "To keep the service secure and to fix problems.",
  ],
    "We do not sell personal information, and we do not use it to advertise other companies' products to you.",
  ] },
  { title: "Why we are allowed to", body: [
    "Under the Nigeria Data Protection Act 2023 we rely on: carrying out the service you asked for; laws that require identity checks and record keeping for financial services; your consent, where we ask for it; and our legitimate interest in keeping the service safe and working.",
  ] },
  { title: "Who we share it with", body: [[
    "The business whose account you hold.",
    "Licensed banks, card issuers, bill payment, crypto and dollar account providers that carry out your transactions.",
    "Our identity verification provider.",
    "Custard AI and the AI model providers that power assistants on our pages.",
    "Companies that host our service, send our emails and provide sign-in, including Lovable and Google.",
    "Regulators, courts and law enforcement when the law requires it.",
  ],
    "Some of these companies process information outside Nigeria. Where they do, we rely on the safeguards the law allows.",
  ] },
  { title: "How long we keep it", body: [
    "We keep account and transaction records for as long as the account is open and afterwards for as long as financial regulations require, which is usually at least five years. Other information is kept only as long as it is needed for the purposes above.",
  ] },
  { title: "Cookies and analytics", body: [
    "Signing in stores a small sign-in record in your browser so you stay signed in. The dashboard also remembers, on your device, which notes you dismissed.",
    "Our hosting provider sets one strictly necessary cookie. It makes sure every page you load comes from the same version of the site. It holds no information about you and expires within 7 days.",
    "We use Lovable's visitor analytics. It uses no cookies, stores nothing on your device, doesn't keep IP addresses and doesn't identify visitors. Lovable collects this data for us, and Lovable's privacy policy at lovable.dev/privacy explains how it handles it.",
    "It records the pages visited, where visitors came from, their country, browser, operating system and device type, how long they stay, how fast pages load, errors, and which buttons and links are clicked. Detailed data is kept for 90 days and daily summaries for a year.",
    "We record clicks and other actions for every visitor, unless your browser sends a Global Privacy Control signal. We count basic visit statistics for every visitor: pages visited, time on page, page speed and errors. This uses no cookies and doesn't identify you.",
    "Our pages load their typeface from Google Fonts, so Google receives your device's internet address when a page loads. Where a business has switched on Custard AI's chat, that chat is loaded from Custard AI.",
  ] },
  { title: "Your rights", body: [
    "You can ask us for a copy of your information, to correct it, to delete it, to stop or limit how we use it, or to move it elsewhere. Where we rely on your consent you can withdraw it at any time. Some records must be kept by law even after you ask us to delete them.",
    "If you are a customer of a business that runs on Quarter, you can also ask that business. If you are unhappy with our answer you can complain to the Nigeria Data Protection Commission.",
  ] },
  { title: "Security", body: [
    "Information is encrypted when it travels and access is limited to what each person and system needs. Money never moves without the account holder's approval. No system is perfectly secure, so please keep your PIN and sign-in details to yourself.",
  ] },
  { title: "Children", body: ["Quarter is not for anyone under 18, and we do not knowingly collect their information."] },
  { title: "Changes", body: ["When we change this policy we will post the new version here and change the date at the top. If a change is significant we will tell businesses in their dashboard."] },
];

export const TERMS: LegalSection[] = [
  { title: "About these terms", body: [
    `These terms are an agreement between you and ${COMPANY}, a company registered in Enugu State, Nigeria, doing business as Quarter ("Quarter", "we"). By creating a dashboard or using a service that runs on Quarter you accept them.`,
    "Quarter is a technology company, not a bank. Accounts, cards, bill payments, crypto and dollar accounts are provided by licensed institutions we work with, and their rules also apply.",
  ] },
  { title: "Your account", body: [[
    "You must be at least 18 and able to enter into a contract for your business.",
    "Give us accurate information and keep it up to date.",
    "Keep your password, keys and PIN to yourself. You are responsible for what is done with them.",
    "A new business starts in test mode. Real customers and money open once we approve the business, which we may decline.",
  ] ] },
  { title: "What a business agrees to", body: [[
    "You are responsible for your own customers, including answering them and telling them how their information is used.",
    "You will only offer the service for lawful purposes and in line with Nigerian financial regulations.",
    "You will show your customers the prices they pay before they pay them.",
    "You will not present Quarter's licensed partners as your own licence.",
  ] ] },
  { title: "Prices, earnings and credit", body: [[
    "Quarter's price for each service is shown in your dashboard. You may add your own price on top where the dashboard allows it, and what you add is yours.",
    "Airtime and data carry no fee. The network's commission is shared between you and Quarter.",
    "Your earnings can be cashed out to the bank account registered for your business. A cash-out fee, shown before you confirm, applies.",
    "Some services Quarter pays for on your behalf, such as identity checks, are charged to your credit. Each business starts with a free amount of credit. A credit balance below zero is an amount you owe us.",
    "We may change our prices. We will show the new prices in your dashboard before they apply.",
  ] ] },
  { title: "Customers and their money", body: [[
    "Every payment needs the account holder's approval with their PIN.",
    "Accounts have levels with limits. Higher levels need more identity checks.",
    "A payment that has been sent usually cannot be reversed. Check the details before you approve.",
    "We or our partners may delay, refuse or reverse a transaction, or freeze an account, where the law, a regulator or a fraud concern requires it.",
  ] ] },
  { title: "Crypto", body: [
    "Crypto prices move quickly and you can lose money. An order is priced when it is paid and may take some minutes to complete. Crypto sent to a wrong address cannot be recovered. Nothing on Quarter is investment advice.",
  ] },
  { title: "Assistants", body: [
    "Assistants on Quarter can show a screen, explain what happened and fill in a form. They can be wrong, so check what they prepare. An assistant never moves money on its own: the account holder approves every payment.",
  ] },
  { title: "What is not allowed", body: [[
    "Fraud, money laundering, financing of terrorism or any other unlawful use.",
    "Using someone else's identity or opening accounts for people who have not agreed to it.",
    "Trying to break, overload or get around the security of the service.",
    "Copying or reselling the service other than through your Quarter dashboard.",
  ] ] },
  { title: "Your brand and ours", body: [
    "You keep the rights to your name, logo and content, and allow us to show them on the pages we run for you. Quarter's software, name and marks remain ours.",
  ] },
  { title: "Suspension and ending", body: [
    "You can stop using Quarter at any time. We may suspend or close a business or an account that breaks these terms, puts customers at risk, or where a regulator or partner requires it. Money that is lawfully owed to you or your customers will still be paid out, subject to the law.",
  ] },
  { title: "Our responsibility", body: [
    "We work to keep Quarter available and correct, but it is provided as it is. To the extent the law allows, we are not responsible for indirect losses, lost profit, or failures caused by banks, networks or other providers outside our control. Nothing in these terms limits a responsibility that the law does not allow us to limit.",
  ] },
  { title: "Law", body: ["These terms are governed by the laws of the Federal Republic of Nigeria, and the courts of Nigeria decide any dispute about them."] },
  { title: "Changes", body: ["We may update these terms. We will post the new version here and change the date at the top. Continuing to use Quarter after a change means you accept it."] },
];
