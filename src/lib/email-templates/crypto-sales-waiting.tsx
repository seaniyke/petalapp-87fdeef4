/**
 * Owner notice: customers have sold crypto, the platform holds their coins, and the main bank account is short of
 * the naira to pay them. Sent at most once every six hours by src/server/rails/crypto-ramp.server.ts.
 */
import * as React from "react";
import { Body, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props { count?: string; naira?: string; coins?: string }

const CryptoSalesWaitingEmail = ({ count = "1", naira = "", coins = "" }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{`${count} crypto sale${count === "1" ? "" : "s"} waiting for naira`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>Quarter</Text>
        <Heading style={h1}>{`${count} crypto sale${count === "1" ? " is" : "s are"} waiting for naira`}</Heading>
        <Text style={text}>Customers sold crypto and their coins are in the crypto account. The main bank account does not hold enough naira to pay them yet. They see their sale as being processed.</Text>
        {naira ? <Text style={text}>{"Naira to pay out: "}<strong>{naira}</strong></Text> : null}
        {coins ? <Text style={text}>{"Coins to turn into naira: "}<strong>{coins}</strong></Text> : null}
        <Text style={text}>Move the naira into the main bank account and each sale is paid by itself within a minute. Nothing has failed and nothing was sent back.</Text>
        <Text style={muted}>You will not get this again for six hours unless the queue clears and fills up again.</Text>
      </Container>
    </Body>
  </Html>
);

export const template = {
  component: CryptoSalesWaitingEmail,
  subject: (d: Record<string, any>) => `${d.count ?? "1"} crypto sale(s) waiting for naira`,
  displayName: "Crypto sales waiting",
  previewData: { count: "2", naira: "₦365,000.00", coins: "250.00 USDT" },
} satisfies TemplateEntry;

const main = { backgroundColor: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif" };
const container = { padding: "28px 24px", maxWidth: "520px" };
const brand = { fontSize: "15px", fontWeight: 700, color: "#18181b", margin: "0 0 20px" };
const h1 = { fontSize: "22px", fontWeight: 700, color: "#18181b", margin: "0 0 16px" };
const text = { fontSize: "15px", lineHeight: "24px", color: "#27272a", margin: "0 0 14px" };
const muted = { fontSize: "13px", lineHeight: "20px", color: "#71717a", margin: "18px 0 0" };
