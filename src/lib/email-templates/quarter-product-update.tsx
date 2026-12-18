import * as React from "react";
import { Link, Text } from "@react-email/components";
import { Action, Lead, Q, QuarterEmail, Title } from "./quarter-kit";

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
    <QuarterEmail preview={bodyText.slice(0, 120)}
      footnote={<>You received this because the {businessName} account opted in to Quarter product updates. Sign-in and account emails are not affected by opting out. <Link href={unsubscribeUrl} style={{ color: Q.soft, textDecoration: "underline" }}>Unsubscribe from product updates</Link></>}>
      <Text style={{ margin: "0 0 12px", fontSize: "12px", lineHeight: "16px", fontWeight: 600, letterSpacing: "1.2px", textTransform: "uppercase", color: Q.faint }}>For {businessName}</Text>
      <Title>{subject}</Title>
      {bodyText.split(/\n{2,}/).map((paragraph, index) => <Lead key={index}>{paragraph}</Lead>)}
      {linkUrl && linkLabel ? <Action href={linkUrl}>{linkLabel}</Action> : null}
    </QuarterEmail>
  );
}
