/**
 * Quarter's own emails to a business owner: a welcome when the business is registered (test mode), and a note
 * when Quarter approves it for real customers and money. Sent by src/server/rails/owner-email.server.ts.
 */
import * as React from "react";
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props {
  businessName?: string;
  stage?: "welcome" | "live";
  dashboardUrl?: string;
}

const title = (stage: string | undefined, name: string) => (stage === "live" ? `${name} is live on Quarter` : `Welcome to Quarter, ${name}`);

const BusinessWelcomeEmail = ({ businessName = "Your business", stage = "welcome", dashboardUrl = "https://usequarter.com/dashboard" }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{stage === "live" ? "Real customers and money are now open." : "Your dashboard is ready in test mode."}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>Quarter</Text>
        <Heading style={h1}>{title(stage, businessName)}</Heading>
        {stage === "live" ? (
          <>
            <Text style={text}>{`Quarter has approved ${businessName}. Your customers can now open accounts, move money and pay bills, and what you earn shows on your dashboard as it happens.`}</Text>
            <Text style={text}>One thing to do first: add the bank account your earnings are paid to, so you can cash out.</Text>
          </>
        ) : (
          <>
            <Text style={text}>{`${businessName} is set up on Quarter in test mode. You can get everything ready now: your colour and logo, your prices, and the link that puts the bank in your app.`}</Text>
            <Text style={text}>Real customers and money open once Quarter approves your business. We will email you when that happens.</Text>
          </>
        )}
        <Button href={dashboardUrl} style={button}>Open your dashboard</Button>
        <Text style={muted}>You are getting this because this email address registered a business on Quarter. If that was not you, reply to this email and we will look into it.</Text>
      </Container>
    </Body>
  </Html>
);

export const template = {
  component: BusinessWelcomeEmail,
  subject: (d: Record<string, any>) => title(d.stage, String(d.businessName ?? "your business")),
  displayName: "Quarter business welcome",
  previewData: { businessName: "Monex", stage: "welcome", dashboardUrl: "https://usequarter.com/dashboard" },
} satisfies TemplateEntry;

const main = { backgroundColor: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif" };
const container = { padding: "28px 24px", maxWidth: "520px" };
const brand = { fontSize: "15px", fontWeight: 700, color: "#18181b", margin: "0 0 20px" };
const h1 = { fontSize: "22px", fontWeight: 700, color: "#18181b", margin: "0 0 16px" };
const text = { fontSize: "15px", lineHeight: "24px", color: "#27272a", margin: "0 0 14px" };
const button = { display: "inline-block", backgroundColor: "#18181b", color: "#ffffff", fontSize: "15px", fontWeight: 700, padding: "12px 20px", borderRadius: "8px", textDecoration: "none", margin: "6px 0 0" };
const muted = { fontSize: "13px", lineHeight: "20px", color: "#71717a", margin: "22px 0 0" };
