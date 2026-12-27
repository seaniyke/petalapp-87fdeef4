/**
 * Quarter's go-live emails to a business owner: application received, more needed and declined. The invoice
 * that follows an approval is in quarter-invoice.tsx. Sent by src/server/rails/golive.server.ts.
 */
import * as React from "react";
import { Action, Lead, Note, QuarterEmail, Rows, Title } from "./quarter-kit";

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
      {d.declined ? <Note>Your product stays in test mode. Reply to this email if you'd like to talk it through.</Note> : <Action href={d.url}>Update your application</Action>}
      {d.declined ? null : <Note>Everything else you told us is saved. Change what's needed and send it again.</Note>}
    </QuarterEmail>
  );
}

export type Approved = { businessName: string; url: string };
export const approvedSubject = (d: Pick<Approved, "businessName">) => `${d.businessName} is approved`;
export function QuarterApprovedEmail(d: Approved) {
  return (
    <QuarterEmail preview={`${d.businessName} is approved. Sign your agreement to go live.`} footnote={owns(d.businessName)}>
      <Title>You're approved.</Title>
      <Lead>{`One step left for ${d.businessName}: read your agreement and sign it. You do it right on your screen and it takes about two minutes.`}</Lead>
      <Action href={d.url}>Sign your agreement</Action>
      <Note>No witness is needed. You get your signed copy by email the moment you finish.</Note>
    </QuarterEmail>
  );
}

export type Signed = { businessName: string; number: string; signedOn: string; url: string; forQuarter: boolean };
export const signedSubject = (d: Pick<Signed, "businessName" | "forQuarter">) => (d.forQuarter ? `${d.businessName} signed its agreement` : `Your signed agreement with Quarter`);
export function QuarterAgreementSignedEmail(d: Signed) {
  return (
    <QuarterEmail preview={d.forQuarter ? `${d.businessName} signed agreement ${d.number}.` : `Your signed agreement ${d.number} is attached.`} footnote={d.forQuarter ? "You are getting this because you run Quarter." : owns(d.businessName)}>
      <Title>{d.forQuarter ? `${d.businessName} has signed.` : "It's signed."}</Title>
      <Lead>{d.forQuarter ? `Agreement ${d.number} was signed on ${d.signedOn}. The signed copy is attached and kept under Businesses, Agreements.` : `Thank you. Agreement ${d.number} between ${d.businessName} and Quarter was signed on ${d.signedOn}. Your copy is attached.`}</Lead>
      <Action href={d.url}>{d.forQuarter ? "Open agreements" : "Open your agreement"}</Action>
    </QuarterEmail>
  );
}

export type Problem = { businessName: string; from: string; message: string; sentAt: string; url: string };
export const problemSubject = (d: Pick<Problem, "businessName">) => `${d.businessName} needs help`;
export function QuarterProblemEmail(d: Problem) {
  return (
    <QuarterEmail preview={`${d.businessName}: ${d.message.slice(0, 90)}`} footnote="You are getting this because you run Quarter.">
      <Title>{`${d.businessName} needs help.`}</Title>
      <Lead>{d.message}</Lead>
      <Rows rows={[["From", d.from], ["Sent", d.sentAt]]} />
      <Action href={d.url}>Open this business</Action>
    </QuarterEmail>
  );
}
