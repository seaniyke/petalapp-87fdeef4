/**
 * Owner notice: customers have paid for crypto and their orders have waited too long for coins.
 * Sent at most once every six hours by src/server/rails/crypto-orders.server.ts.
 */
import * as React from "react";
import { Body, Container, Head, Heading, Html, Preview, Text } from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props { count?: string; needs?: string }

const CryptoOrdersWaitingEmail = ({ count = "1", needs = "" }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{`${count} paid crypto order${count === "1" ? "" : "s"} waiting for coins`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>Quarter</Text>
        <Heading style={h1}>{`${count} paid crypto order${count === "1" ? " is" : "s are"} waiting`}</Heading>
        <Text style={text}>Customers have paid in naira and their orders have waited more than 15 minutes. The naira is in the main bank account.</Text>
        {needs ? <Text style={text}>{"Coins owed: "}<strong>{needs}</strong></Text> : null}
        <Text style={text}>Add naira or coins to the crypto account and the orders complete by themselves within a minute. Nothing has been refunded or cancelled.</Text>
        <Text style={muted}>You will not get this again for six hours unless the queue clears and fills up again.</Text>
      </Container>
    </Body>
  </Html>
);

export const template = {
  component: CryptoOrdersWaitingEmail,
  subject: (d: Record<string, any>) => `${d.count ?? "1"} paid crypto order(s) waiting for coins`,
  displayName: "Crypto orders waiting",
  previewData: { count: "3", needs: "250.00 USDT, 0.004 BTC" },
} satisfies TemplateEntry;

const main = { backgroundColor: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif" };
const container = { padding: "28px 24px", maxWidth: "520px" };
const brand = { fontSize: "15px", fontWeight: 700, color: "#18181b", margin: "0 0 20px" };
const h1 = { fontSize: "22px", fontWeight: 700, color: "#18181b", margin: "0 0 16px" };
const text = { fontSize: "15px", lineHeight: "24px", color: "#27272a", margin: "0 0 14px" };
const muted = { fontSize: "13px", lineHeight: "20px", color: "#71717a", margin: "18px 0 0" };
