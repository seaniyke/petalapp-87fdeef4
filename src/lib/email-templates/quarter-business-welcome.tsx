/**
 * Quarter's own emails to a business owner: a welcome when the business is registered (test mode), and a note
 * when Quarter approves it for real customers and money. Sent by src/server/rails/owner-email.server.ts.
 */
import * as React from "react";
import { Action, Lead, QuarterEmail, Title } from "./quarter-kit";
import type { TemplateEntry } from "./registry";

interface Props {
  businessName?: string;
  stage?: "welcome" | "live";
  dashboardUrl?: string;
}

const title = (stage: string | undefined, name: string) => (stage === "live" ? `${name} is live on Quarter` : `Welcome to Quarter, ${name}`);

const BusinessWelcomeEmail = ({ businessName = "Your business", stage = "welcome", dashboardUrl = "https://usequarter.com/dashboard" }: Props) => (
  <QuarterEmail preview={stage === "live" ? "Real customers and money are now open." : "Your dashboard is ready in test mode."}
    footnote="You are getting this because this email address registered a business on Quarter. If that was not you, reply to this email and we will look into it.">
    <Title>{stage === "live" ? `${businessName} is live.` : `Welcome to Quarter, ${businessName}.`}</Title>
    {stage === "live" ? (
      <>
        <Lead>{`Quarter has approved ${businessName}. Your customers can now open accounts, move money and pay bills, and what you earn shows on your dashboard as it happens.`}</Lead>
        <Lead>One thing to do first: add the bank account your earnings are paid to, so you can cash out.</Lead>
      </>
    ) : (
      <>
        <Lead>{`${businessName} is set up on Quarter in test mode. You can get everything ready now: your colour and logo, your prices, and the link that puts the bank in your app.`}</Lead>
        <Lead>Real customers and money open once Quarter approves your business. We will email you when that happens.</Lead>
      </>
    )}
    <Action href={dashboardUrl}>Open your dashboard</Action>
  </QuarterEmail>
);

export const template = {
  component: BusinessWelcomeEmail,
  subject: (d: Record<string, any>) => title(d.stage, String(d.businessName ?? "your business")),
  displayName: "Quarter business welcome",
  previewData: { businessName: "Monex", stage: "welcome", dashboardUrl: "https://usequarter.com/dashboard" },
} satisfies TemplateEntry;
