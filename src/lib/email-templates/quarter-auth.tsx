import * as React from "react";
import { Body, Button, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";

export type QuarterAuthType = "signup" | "invite" | "magiclink" | "recovery" | "email_change" | "reauthentication";

const COPY: Record<QuarterAuthType, { subject: string; title: string; intro: string; cta: string; preview: string }> = {
  signup: { subject: "Confirm your Quarter account", title: "Finish creating your account", intro: "Confirm this email address to open your Quarter business dashboard.", cta: "Confirm email", preview: "One step left before your Quarter dashboard." },
  invite: { subject: "Your Quarter invitation", title: "Your business dashboard is waiting", intro: "Accept this invitation to join your business on Quarter.", cta: "Accept invitation", preview: "You have been invited to Quarter." },
  magiclink: { subject: "Sign in to Quarter", title: "Your secure sign-in link", intro: "Use this one-time link to sign in to your Quarter business dashboard.", cta: "Sign in", preview: "Your one-time Quarter sign-in link." },
  recovery: { subject: "Reset your Quarter password", title: "Choose a new password", intro: "We received a request to reset the password for your Quarter account.", cta: "Reset password", preview: "Reset your Quarter password." },
  email_change: { subject: "Confirm your new Quarter email", title: "Confirm this email address", intro: "Confirm the new email address for your Quarter account.", cta: "Confirm new email", preview: "Confirm your new Quarter email address." },
  reauthentication: { subject: "Your Quarter verification code", title: "Confirm it is you", intro: "Enter this code to continue with the sensitive account change you requested.", cta: "Open Quarter", preview: "Your Quarter verification code." },
};

export const quarterAuthSubject = (type: QuarterAuthType) => COPY[type].subject;

export function QuarterAuthEmail({ type, url, token }: { type: QuarterAuthType; url: string; token?: string }) {
  const copy = COPY[type];
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{copy.preview}</Preview>
      <Body style={main}>
        <Container style={container}>
          <Text style={brand}><span style={mark}>Qtr</span> Quarter</Text>
          <Heading style={h1}>{copy.title}</Heading>
          <Text style={text}>{copy.intro}</Text>
          {type === "reauthentication" && token ? <Text style={code}>{token}</Text> : <Button href={url} style={button}>{copy.cta}</Button>}
          <Text style={muted}>This link or code is for you alone. If you did not ask for it, you can ignore this email; nothing changes.</Text>
          <Text style={footer}>Quarter · HashIT App Limited</Text>
        </Container>
      </Body>
    </Html>
  );
}

const main = { backgroundColor: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif", padding: "24px 0" };
const container = { backgroundColor: "#ffffff", border: "1px solid #e7e5e4", borderRadius: "16px", padding: "30px 26px", maxWidth: "520px" };
const brand = { display: "flex", alignItems: "center", gap: "9px", color: "#18181b", fontSize: "17px", fontWeight: 700, margin: "0 0 26px" };
const mark = { display: "inline-block", backgroundColor: "#18181b", color: "#ffffff", borderRadius: "7px", padding: "5px 7px", fontSize: "12px" };
const h1 = { color: "#18181b", fontSize: "25px", lineHeight: "32px", letterSpacing: "-0.5px", margin: "0 0 14px" };
const text = { color: "#3f3f46", fontSize: "15px", lineHeight: "24px", margin: "0 0 22px" };
const button = { backgroundColor: "#18181b", color: "#ffffff", borderRadius: "8px", padding: "13px 20px", fontSize: "15px", fontWeight: 700, textDecoration: "none" };
const code = { color: "#18181b", backgroundColor: "#f5f5f4", borderRadius: "10px", padding: "16px", textAlign: "center" as const, fontSize: "28px", letterSpacing: "8px", fontWeight: 700 };
const muted = { color: "#71717a", fontSize: "13px", lineHeight: "20px", margin: "24px 0 0" };
const footer = { color: "#a1a1aa", borderTop: "1px solid #e7e5e4", paddingTop: "18px", margin: "24px 0 0", fontSize: "12px" };
