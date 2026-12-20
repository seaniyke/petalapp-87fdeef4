/**
 * A one-time code for a business's customer: to sign in on the business's banking address, or to set their PIN.
 * Sent by src/server/rails/bank.server.ts only when that customer asks for it.
 */
import * as React from "react";
import { Body, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";
import { BusinessBrand } from "./quarter-kit";
import type { TemplateEntry } from "./registry";

interface Props {
  businessName?: string;
  logoUrl?: string | null;
  code?: string;
  purpose?: "sign_in" | "pin" | "sign_up";
  minutes?: number;
  firstName?: string | null;
}

const title = (purpose?: string) => (purpose === "pin" ? "Your code to set your PIN" : purpose === "sign_up" ? "Confirm your email" : "Your sign-in code");

const CustomerCodeEmail = ({ businessName = "Your account", logoUrl, code = "000000", purpose = "sign_in", minutes = 10, firstName }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{`${code} is your ${businessName} code`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <BusinessBrand businessName={businessName} logoUrl={logoUrl} />
        <Heading style={h1}>{title(purpose)}</Heading>
        <Text style={text}>{firstName ? `Hi ${firstName},` : "Hi,"}</Text>
        <Text style={text}>
          {purpose === "pin" ? "Use this code to set the PIN that approves your payments:" : purpose === "sign_up" ? `Use this code to confirm your email and open your ${businessName} account:` : `Use this code to sign in to your ${businessName} account:`}
        </Text>
        <Text style={codeStyle}>{code}</Text>
        <Text style={text}>{`It works once and expires in ${minutes} minutes.`}</Text>
        <Text style={muted}>
          {`Nobody from ${businessName} will ever ask you for this code. If you didn't ask for it, ignore this email and your account stays as it is.`}
        </Text>
      </Container>
    </Body>
  </Html>
);

export const template = {
  component: CustomerCodeEmail,
  subject: (d: Record<string, any>) => `${d.code ?? ""} is your ${d.businessName ?? "account"} code`.trim(),
  displayName: "Customer sign-in code",
  previewData: { businessName: "Monex", code: "482913", purpose: "sign_in", minutes: 10, firstName: "Ada" },
} satisfies TemplateEntry;

const main = { backgroundColor: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif" };
const container = { padding: "28px 24px", maxWidth: "520px" };
const h1 = { fontSize: "22px", fontWeight: 700, color: "#18181b", margin: "0 0 16px" };
const text = { fontSize: "15px", lineHeight: "24px", color: "#27272a", margin: "0 0 14px" };
const codeStyle = { fontSize: "32px", fontWeight: 700, letterSpacing: "6px", color: "#18181b", margin: "8px 0 18px" };
const muted = { fontSize: "13px", lineHeight: "20px", color: "#71717a", margin: "18px 0 0" };
