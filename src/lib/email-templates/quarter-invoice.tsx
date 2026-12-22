/**
 * Quarter's invoice emails to a business owner: the invoice itself (sent with an approval) and the receipt once
 * any invoice is paid. Both carry the PDF. Figures and words arrive ready; sent by src/server/rails/invoices.server.ts.
 */
import * as React from "react";
import { Action, Figure, Lead, Note, QuarterEmail, Rows, Title } from "./quarter-kit";

const owns = (name: string) => `You are getting this because you own the ${name} account on Quarter.`;

export type Invoice = { businessName: string; amount: string; number: string; issued: string; payUrl: string; item: string };
export const invoiceSubject = (d: Pick<Invoice, "businessName" | "number">) => `${d.businessName} is approved. Invoice ${d.number}`;
export function QuarterInvoiceEmail(d: Invoice) {
  return (
    <QuarterEmail preview={`${d.businessName} is approved. Pay ${d.amount} and you're live.`} footnote={`${owns(d.businessName)} Your invoice is attached.`}>
      <Figure label={`Invoice ${d.number}`} value={d.amount} unit={`to launch ${d.businessName}`} tone="warn" />
      <Title>You're approved.</Title>
      <Lead>{`Pay your invoice and ${d.businessName} goes live straight away, with real customers and real money.`}</Lead>
      <Rows rows={[["Invoice", d.number], ["For", d.item], ["Issued", d.issued], ["Due", "On receipt"]]} />
      <Action href={d.payUrl}>{`Pay ${d.amount}`}</Action>
      <Note>The button opens your bank transfer details straight away. Your invoice is attached to this email as a PDF.</Note>
    </QuarterEmail>
  );
}

export type Paid = { businessName: string; amount: string; number: string; paidOn: string; url: string; item: string; title: string; detail: string };
export function QuarterInvoicePaidEmail(d: Paid) {
  return (
    <QuarterEmail preview={`We received ${d.amount}. ${d.title}.`} footnote={`${owns(d.businessName)} Your paid invoice is attached. Keep it as your receipt.`}>
      <Figure label="Paid" value={d.amount} unit={`invoice ${d.number}`} tone="good" />
      <Title>{`${d.title.replace(/\.$/, "")}.`}</Title>
      <Lead>{d.detail}</Lead>
      <Rows rows={[["Invoice", d.number], ["For", d.item], ["Paid", d.amount], ["Date", d.paidOn]]} />
      <Action href={d.url}>Open your dashboard</Action>
    </QuarterEmail>
  );
}
