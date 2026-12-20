/**
 * Quarter's email design system: one look for every email Quarter sends in its own name (sign-in, welcome,
 * credit, product updates). Templates compose these parts and never restate colours, type sizes or spacing.
 * Layout is tables and inline blocks only, because mail apps ignore flex and grid.
 */
import * as React from "react";
import { Body, Button, Column, Container, Head, Heading, Html, Img, Link, Preview, Row, Section, Text } from "@react-email/components";

export const Q = {
  ink: "#1d1d1f", soft: "#6e6e73", faint: "#86868b", line: "#e8e8ed", panel: "#f5f5f7", black: "#000000", white: "#ffffff",
  amber: "#ffb340", red: "#ff6961", green: "#62d98b",
  font: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif",
} as const;

export type Tone = "plain" | "good" | "warn" | "bad";
const toneColor: Record<Tone, string> = { plain: Q.white, good: Q.green, warn: Q.amber, bad: Q.red };

/** The page every Quarter email sits in: the mark on top, the content, then one quiet footer. */
export function QuarterEmail({ preview, children, footnote }: { preview: string; children: React.ReactNode; footnote?: React.ReactNode }) {
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light only" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: Q.white, fontFamily: Q.font, margin: "0", padding: "0" }}>
        <Container style={{ maxWidth: "560px", padding: "36px 24px 44px" }}>
          <Text style={{ margin: "0 0 34px", fontSize: "19px", lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.4px", color: Q.ink }}>
            <span style={{ display: "inline-block", backgroundColor: Q.black, color: Q.white, borderRadius: "8px", padding: "0 8px", fontSize: "13px", lineHeight: "30px", letterSpacing: "-0.2px", marginRight: "9px", verticalAlign: "top" }}>Qtr</span>
            Quarter
          </Text>
          {children}
          <Section style={{ borderTop: `1px solid ${Q.line}`, marginTop: "40px", paddingTop: "22px" }}>
            {footnote ? <Text style={small}>{footnote}</Text> : null}
            <Text style={small}>Quarter is a product of HashIT App Limited, Enugu State, Nigeria. Questions? Reply to this email or write to <Link href="mailto:hello@usequarter.com" style={{ color: Q.soft, textDecoration: "underline" }}>hello@usequarter.com</Link>.</Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

/**
 * The page for an email a business sends its own customers (money in and out, card, PIN): the business's name
 * on top instead of Quarter's mark, the same parts inside, and a footer that speaks for the business.
 */
export function BusinessBrand({ businessName, logoUrl }: { businessName: string; logoUrl?: string | null }) {
  return (
    <Section style={{ margin: "0 0 34px" }}>
      {logoUrl ? <Img src={logoUrl} alt={businessName} height={48} style={{ display: "block", height: "48px", width: "auto", maxWidth: "180px", objectFit: "contain", marginBottom: "10px" }} /> : null}
      <Text style={{ margin: "0", fontSize: "19px", lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.4px", color: Q.ink }}>{businessName}</Text>
    </Section>
  );
}

export function BusinessEmail({ businessName, logoUrl, preview, children }: { businessName: string; logoUrl?: string | null; preview: string; children: React.ReactNode }) {
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light only" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: Q.white, fontFamily: Q.font, margin: "0", padding: "0" }}>
        <Container style={{ maxWidth: "560px", padding: "36px 24px 44px" }}>
          <BusinessBrand businessName={businessName} logoUrl={logoUrl} />
          {children}
          <Section style={{ borderTop: `1px solid ${Q.line}`, marginTop: "40px", paddingTop: "22px" }}>
            <Text style={small}>{`You are getting this because you have an account with ${businessName}. Nobody from ${businessName} will ever ask for your PIN or a code. If this was not you, reply to this email straight away.`}</Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

/** The one big number of an email, on a black card. */
export function Figure({ label, value, unit, tone = "plain" }: { label: string; value: string; unit: string; tone?: Tone }) {
  return (
    <Section style={{ backgroundColor: Q.black, borderRadius: "22px", padding: "30px 28px 32px", margin: "0 0 34px" }}>
      <Text style={{ margin: "0 0 14px", fontSize: "12px", lineHeight: "16px", fontWeight: 600, letterSpacing: "1.2px", textTransform: "uppercase", color: toneColor[tone] }}>{label}</Text>
      <Text style={{ margin: "0", fontSize: "60px", lineHeight: "62px", fontWeight: 700, letterSpacing: "-2.6px", color: Q.white }}>{value}</Text>
      <Text style={{ margin: "8px 0 0", fontSize: "17px", lineHeight: "24px", fontWeight: 500, color: "#a1a1a6" }}>{unit}</Text>
    </Section>
  );
}

export function Title({ children }: { children: React.ReactNode }) {
  return <Heading as="h1" style={{ margin: "0 0 16px", fontSize: "34px", lineHeight: "38px", fontWeight: 700, letterSpacing: "-1.2px", color: Q.ink }}>{children}</Heading>;
}

export function Lead({ children }: { children: React.ReactNode }) {
  return <Text style={{ margin: "0 0 16px", fontSize: "17px", lineHeight: "26px", color: Q.ink, whiteSpace: "pre-line" }}>{children}</Text>;
}

export function Note({ children }: { children: React.ReactNode }) {
  return <Text style={{ margin: "22px 0 0", fontSize: "14px", lineHeight: "21px", color: Q.soft }}>{children}</Text>;
}

/** Label and value lines on a soft grey card, as on a receipt. */
export function Rows({ rows }: { rows: ReadonlyArray<readonly [string, string]> }) {
  return (
    <Section style={{ backgroundColor: Q.panel, borderRadius: "18px", padding: "6px 22px", margin: "22px 0 6px" }}>
      {rows.map(([label, value], i) => (
        <Row key={label} style={i ? { borderTop: `1px solid ${Q.line}` } : {}}>
          <Column style={{ padding: "15px 12px 15px 0", fontSize: "15px", lineHeight: "22px", color: Q.soft, verticalAlign: "top" }}>{label}</Column>
          <Column align="right" style={{ padding: "15px 0", fontSize: "15px", lineHeight: "22px", fontWeight: 600, color: Q.ink, textAlign: "right", verticalAlign: "top" }}>{value}</Column>
        </Row>
      ))}
    </Section>
  );
}

/** The one thing to do next: a black rectangle with small corners, never a pill. */
export function Action({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Section style={{ margin: "26px 0 0" }}>
      <Button href={href} style={{ backgroundColor: Q.black, color: Q.white, borderRadius: "12px", padding: "16px 28px", fontSize: "17px", lineHeight: "22px", fontWeight: 600, letterSpacing: "-0.2px", textDecoration: "none" }}>{children}</Button>
    </Section>
  );
}

/** A code to type in, large and spaced. */
export function Code({ children }: { children: React.ReactNode }) {
  return <Text style={{ margin: "22px 0 6px", backgroundColor: Q.panel, borderRadius: "18px", padding: "24px 12px", textAlign: "center", fontSize: "40px", lineHeight: "44px", fontWeight: 700, letterSpacing: "10px", color: Q.ink }}>{children}</Text>;
}

const small = { margin: "0 0 10px", fontSize: "12px", lineHeight: "18px", color: Q.faint };
