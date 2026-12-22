/**
 * Quarter's emails about a business's own team: the invitation to a new member, and the note that a customer is
 * waiting for an answer. Sent by src/server/rails/team.server.ts and support.server.ts.
 */
import * as React from "react";
import { Action, Lead, Note, QuarterEmail, Rows, Title } from "./quarter-kit";

export type TeamInvite = { businessName: string; role: string; email: string; url: string };
export const teamInviteSubject = (d: Pick<TeamInvite, "businessName">) => `You have been added to ${d.businessName} on Quarter`;
export function QuarterTeamInviteEmail(d: TeamInvite) {
  return (
    <QuarterEmail preview={`${d.businessName} added you to its team.`} footnote={`You are getting this because ${d.businessName} added this address to its team on Quarter.`}>
      <Title>You are on the team.</Title>
      <Lead>{`${d.businessName} added you to its team. Sign in with this email address and its customers and conversations open for you.`}</Lead>
      <Rows rows={[["Business", d.businessName], ["Your role", d.role], ["Sign in with", d.email]]} />
      <Action href={d.url}>Open the dashboard</Action>
      <Note>New to Quarter? Choose "Create account" with this same email address. If you were not expecting this, you can ignore it.</Note>
    </QuarterEmail>
  );
}

export type CustomerWaiting = { businessName: string; customer: string; url: string };
export const customerWaitingSubject = (d: Pick<CustomerWaiting, "customer">) => `${d.customer} is waiting for a reply`;
export function QuarterCustomerWaitingEmail(d: CustomerWaiting) {
  return (
    <QuarterEmail preview={`${d.customer} wrote to ${d.businessName} and is waiting for an answer.`} footnote={`You are getting this because you are on ${d.businessName}'s team on Quarter.`}>
      <Title>A customer is waiting.</Title>
      <Lead>{`${d.customer} wrote to ${d.businessName} and nobody has answered yet. Their message is in your inbox.`}</Lead>
      <Action href={d.url}>Open the inbox</Action>
      <Note>The message itself is not in this email, so a customer's details stay inside your dashboard.</Note>
    </QuarterEmail>
  );
}
