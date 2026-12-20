/**
 * An alert a business sends one of its own customers: money in, money out, a bill paid, a card, or a changed
 * PIN. Words and figures arrive ready from src/server/rails/customer-alert.ts; sent by customer-alert.server.ts
 * through the business's own email account, or through Quarter's sender under the business's name.
 */
import * as React from "react";
import type { TemplateEntry } from "./registry";
import { BusinessEmail, Figure, Lead, Note, Rows, Title, type Tone } from "./quarter-kit";

interface Props {
  businessName?: string;
  logoUrl?: string | null;
  firstName?: string | null;
  subject?: string;
  title?: string;
  lead?: string;
  figure?: { label: string; value: string; unit: string; tone: Tone } | null;
  rows?: [string, string][];
  note?: string | null;
}

const CustomerAlertEmail = ({ businessName = "Your account", logoUrl, firstName, title = "An update on your account", lead = "", figure, rows = [], note }: Props) => (
  <BusinessEmail businessName={businessName} logoUrl={logoUrl} preview={lead || title}>
    {figure ? <Figure label={figure.label} value={figure.value} unit={figure.unit} tone={figure.tone} /> : null}
    <Title>{title}</Title>
    {firstName ? <Lead>{`Hi ${firstName},`}</Lead> : null}
    <Lead>{lead}</Lead>
    {rows.length ? <Rows rows={rows} /> : null}
    {note ? <Note>{note}</Note> : null}
  </BusinessEmail>
);

export const template = {
  component: CustomerAlertEmail,
  subject: (d: Record<string, any>) => String(d["subject"] ?? `An update from ${d["businessName"] ?? "your account"}`),
  displayName: "Customer alert",
  previewData: {
    businessName: "Monex", firstName: "Ada", subject: "₦25,000.00 arrived in your Monex account", title: "Money arrived.", lead: "₦25,000.00 was paid into your account.",
    figure: { label: "Money in", value: "₦25,000.00", unit: "naira", tone: "good" }, rows: [["Amount", "₦25,000.00"], ["Date", "18 Dec 2026, 13:31 (Lagos time)"], ["Reference", "QTR-3F9A21C0D4"]], note: null,
  },
} satisfies TemplateEntry;
