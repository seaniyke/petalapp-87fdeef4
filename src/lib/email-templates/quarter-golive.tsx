/**
 * Quarter's go-live emails to a business owner: application received, more needed, declined, approved with an
 * invoice, and paid. Figures arrive already formatted; sent by src/server/rails/golive.server.ts.
 */
import * as React from "react";
import { Action, Figure, Lead, Note, QuarterEmail, Rows, Title } from "./quarter-kit";

const owns = (name: string) => `You are getting this because you own the ${name} account on Quarter.`;

export type Received = { businessName: string; hours: number; url: string };
export const receivedSubject = (d: Pick<Received, "businessName">) => `We have ${d.businessName}'s application`;
export function QuarterApplicationReceivedEmail(d: Received) {
  return (
    <QuarterEmail preview={`We'll review ${d.businessName} within ${d.hours} hours.`} footnote={owns(d.businessName)}>
      <Title>We've got your application.</Title>
      <Lead>{`We'll review ${d.businessName} and email you within ${d.hours} hours. There's nothing more to do, so keep testing in the meantime.`}</Lead>
      <Action href={d.url}>Open your dashboard</Action>
    </QuarterEmail>
  );
}

export type Reply = { businessName: string; note: string; url: string; declined: boolean };
export const replySubject = (d: Pick<Reply, "businessName" | "declined">) => (d.declined ? `About ${d.businessName}'s application` : `One more thing for ${d.businessName}`);
export function QuarterApplicationReplyEmail(d: Reply) {
  return (
    <QuarterEmail preview={d.declined ? `We can't approve ${d.businessName} yet.` : `We need one more thing to approve ${d.businessName}.`} footnote={owns(d.businessName)}>
      <Title>{d.declined ? "We can't approve this yet." : "One more thing."}</Title>
      <Lead>{d.note}</Lead>
      {d.declined ? <Note>Your test bank stays as it is. Reply to this email if you'd like to talk it through.</Note> : <Action href={d.url}>Update your application</Action>}
      {d.declined ? null : <Note>Everything else you told us is saved. Change what's needed and send it again.</Note>}
    </QuarterEmail>
  );
}

export type Invoice = { businessName: string; amount: string; number: string; issued: string; payUrl: string };
export const invoiceSubject = (d: Pick<Invoice, "businessName" | "number">) => `${d.businessName} is approved. Invoice ${d.number}`;
export function QuarterInvoiceEmail(d: Invoice) {
  return (
    <QuarterEmail preview={`${d.businessName} is approved. Pay ${d.amount} and you're live.`} footnote={`${owns(d.businessName)} Your invoice is attached.`}>
      <Figure label={`Invoice ${d.number}`} value={d.amount} unit={`to launch ${d.businessName}`} tone="warn" />
      <Title>You're approved.</Title>
      <Lead>{`Pay your invoice and ${d.businessName} goes live straight away, with real customers and real money.`}</Lead>
      <Rows rows={[["Invoice", d.number], ["For", "Product launch"], ["Issued", d.issued], ["Due", "On receipt"]]} />
      <Action href={d.payUrl}>{`Pay ${d.amount}`}</Action>
      <Note>The button opens your payment straight away. Your invoice is attached to this email as a PDF.</Note>
    </QuarterEmail>
  );
}

export type Paid = { businessName: string; amount: string; number: string; paidOn: string; url: string; live: boolean };
export const paidSubject = (d: Pick<Paid, "businessName" | "live">) => (d.live ? `${d.businessName} is live` : `Payment received for ${d.businessName}`);
export function QuarterInvoicePaidEmail(d: Paid) {
  return (
    <QuarterEmail preview={`We received ${d.amount}. ${d.live ? `${d.businessName} is live.` : "Thank you."}`} footnote={`${owns(d.businessName)} Your paid invoice is attached.`}>
      <Figure label="Paid" value={d.amount} unit={`invoice ${d.number}`} tone="good" />
      <Title>{d.live ? "You're live." : "Payment received."}</Title>
      <Lead>{d.live ? `${d.businessName} is open to real customers and real money. Your product no longer carries the preview mark or its limits.` : `Thank you. ${d.businessName}'s product is launched.`}</Lead>
      <Rows rows={[["Invoice", d.number], ["Paid", d.amount], ["Date", d.paidOn]]} />
      <Action href={d.url}>Open your dashboard</Action>
    </QuarterEmail>
  );
}
