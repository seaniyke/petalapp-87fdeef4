/**
 * Quarter's go-live emails to a business owner: application received, more needed and declined. The invoice
 * that follows an approval is in quarter-invoice.tsx. Sent by src/server/rails/golive.server.ts.
 */
import * as React from "react";
import { Action, Lead, Note, QuarterEmail, Title } from "./quarter-kit";

const owns = (name: string) => `You are getting this because you own the ${name} account on Quarter.`;

export type Received = { businessName: string; hours: number; url: string };
export const receivedSubject = (d: Pick<Received, "businessName">) => `We have ${d.businessName}'s application`;
export function QuarterApplicationReceivedEmail(d: Received) {
  return (
    <QuarterEmail preview={`We'll review ${d.businessName} within ${d.hours} hours.`} footnote={owns(d.businessName)}>
      <Title>We've got your application.</Title>
      <Lead>{`We'll review ${d.businessName} and email you within ${d.hours} hours. There's nothing more to do, so keep testing in the meantime.`}</Lead>
      <Action href={d.url}>Open your dashboard</Action>
    </QuarterEmail>
  );
}

export type Reply = { businessName: string; note: string; url: string; declined: boolean };
export const replySubject = (d: Pick<Reply, "businessName" | "declined">) => (d.declined ? `About ${d.businessName}'s application` : `One more thing for ${d.businessName}`);
export function QuarterApplicationReplyEmail(d: Reply) {
  return (
    <QuarterEmail preview={d.declined ? `We can't approve ${d.businessName} yet.` : `We need one more thing to approve ${d.businessName}.`} footnote={owns(d.businessName)}>
      <Title>{d.declined ? "We can't approve this yet." : "One more thing."}</Title>
      <Lead>{d.note}</Lead>
      {d.declined ? <Note>Your test bank stays as it is. Reply to this email if you'd like to talk it through.</Note> : <Action href={d.url}>Update your application</Action>}
      {d.declined ? null : <Note>Everything else you told us is saved. Change what's needed and send it again.</Note>}
    </QuarterEmail>
  );
}
