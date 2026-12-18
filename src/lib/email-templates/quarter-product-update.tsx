import * as React from "react";
import { Body, Button, Container, Head, Heading, Html, Link, Preview, Text } from "@react-email/components";

/** An owner-written update for partners who explicitly opted in. */
export function QuarterProductUpdateEmail({ businessName, subject, bodyText, linkUrl, linkLabel, unsubscribeUrl }: {
  businessName: string;
  subject: string;
  bodyText: string;
  linkUrl?: string;
  linkLabel?: string;
  unsubscribeUrl: string;
}) {
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{bodyText.slice(0, 120)}</Preview>
      <Body style={main}>
        <Container style={container}>
          <Text style={brand}><span style={mark}>Qtr</span> Quarter</Text>
          <Heading style={h1}>{subject}</Heading>
          <Text style={hello}>For {businessName}</Text>
          {bodyText.split(/\n{2,}/).map((paragraph, index) => <Text key={index} style={text}>{paragraph}</Text>)}
          {linkUrl && linkLabel ? <Button href={linkUrl} style={button}>{linkLabel}</Button> : null}
          <Text style={footer}>You received this because the {businessName} account opted in to Quarter product updates. Essential sign-in and account emails are not affected by opting out.</Text>
          <Text style={footer}><Link href={unsubscribeUrl} style={unsubscribe}>Unsubscribe from product updates</Link></Text>
          <Text style={footer}>HashIT App Limited · Enugu State, Nigeria</Text>
        </Container>
      </Body>
    </Html>
  );
}

const main = { backgroundColor: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif", padding: "24px 0" };
const container = { backgroundColor: "#ffffff", border: "1px solid #e7e5e4", borderRadius: "16px", padding: "30px 26px", maxWidth: "540px" };
const brand = { display: "flex", alignItems: "center", gap: "9px", color: "#18181b", fontSize: "17px", fontWeight: 700, margin: "0 0 26px" };
const mark = { display: "inline-block", backgroundColor: "#18181b", color: "#ffffff", borderRadius: "7px", padding: "5px 7px", fontSize: "12px" };
const h1 = { color: "#18181b", fontSize: "25px", lineHeight: "32px", letterSpacing: "-0.5px", margin: "0 0 8px" };
const hello = { color: "#71717a", fontSize: "13px", margin: "0 0 22px" };
const text = { color: "#3f3f46", fontSize: "15px", lineHeight: "24px", whiteSpace: "pre-line" as const, margin: "0 0 16px" };
const button = { backgroundColor: "#18181b", color: "#ffffff", borderRadius: "8px", padding: "13px 20px", fontSize: "15px", fontWeight: 700, textDecoration: "none", margin: "6px 0 12px" };
const footer = { color: "#71717a", borderTop: "1px solid #e7e5e4", paddingTop: "14px", margin: "20px 0 0", fontSize: "12px", lineHeight: "19px" };
const unsubscribe = { color: "#18181b", textDecoration: "underline" };
