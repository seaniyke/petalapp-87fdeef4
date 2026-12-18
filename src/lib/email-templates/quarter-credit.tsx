/**
 * Quarter's credit emails to a business owner: a receipt when bought credits arrive, and a notice when the
 * balance runs low or is used up. Figures arrive already formatted; sent by src/server/rails/credit-email.server.ts.
 */
import * as React from "react";
import { Action, Figure, Lead, Note, QuarterEmail, Rows, Title } from "./quarter-kit";

export type CreditReceipt = { businessName: string; credits: string; paid: string; balance: string; date: string; reference: string; url: string };
export const creditReceiptSubject = (d: Pick<CreditReceipt, "credits" | "businessName">) => `${d.credits} credits added to ${d.businessName}`;

export function QuarterCreditReceiptEmail(d: CreditReceipt) {
  return (
    <QuarterEmail preview={`Your payment of ${d.paid} arrived. ${d.businessName} now has ${d.balance} credits.`}
      footnote={`You are getting this because you own the ${d.businessName} account on Quarter. Keep it as your receipt.`}>
      <Figure label="Credits added" value={`+${d.credits}`} unit="credits" tone="good" />
      <Title>Your payment arrived.</Title>
      <Lead>{`We received your bank transfer and added the credits to ${d.businessName}. They are ready to use now.`}</Lead>
      <Rows rows={[["You paid", d.paid], ["Credits added", d.credits], ["Balance now", `${d.balance} credits`], ["Date", d.date], ["Reference", d.reference]]} />
      <Action href={d.url}>View your credits</Action>
    </QuarterEmail>
  );
}

export type CreditNotice = { businessName: string; level: "low" | "out"; left: string; owed: string; url: string };
export const creditNoticeSubject = (d: Pick<CreditNotice, "level" | "left" | "businessName">) =>
  d.level === "out" ? `${d.businessName} is out of credits` : `${d.businessName} has ${d.left} credits left`;

export function QuarterCreditNoticeEmail(d: CreditNotice) {
  const out = d.level === "out", owing = out && d.owed !== "0";
  return (
    <QuarterEmail preview={out ? `${d.businessName} has used all its credits. Nothing has stopped for your customers.` : `${d.businessName} is down to ${d.left} credits. Top up when you are ready.`}
      footnote={`You are getting this because you own the ${d.businessName} account on Quarter. We send it once each time your credits run low, not every day.`}>
      <Figure label={out ? "Credits used up" : "Credits running low"} value={owing ? d.owed : d.left} unit={owing ? "credits owed" : "credits left"} tone={out ? "bad" : "warn"} />
      <Title>{out ? "You are out of credits." : "Time to top up."}</Title>
      <Lead>{out
        ? `${d.businessName} has used all its credits. Nothing has stopped for your customers. What is used from here is counted as owed and comes out of your next top-up.`
        : `${d.businessName} is running low on credits. Credits cover what Quarter pays for on your behalf, such as identity checks and your assistant.`}</Lead>
      {out ? null : <Lead>Nothing stops for your customers if you run out. What is used after that is counted as owed and comes out of your next top-up.</Lead>}
      <Action href={d.url}>Add credits</Action>
      <Note>You pay by bank transfer and the credits arrive as soon as the bank confirms it, usually within a minute.</Note>
    </QuarterEmail>
  );
}
