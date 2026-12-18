import * as React from "react";
import { Action, Code, Lead, Note, QuarterEmail, Title } from "./quarter-kit";

export type QuarterAuthType = "signup" | "invite" | "magiclink" | "recovery" | "email_change" | "reauthentication";

const COPY: Record<QuarterAuthType, { subject: string; title: string; intro: string; cta: string; preview: string }> = {
  signup: { subject: "Confirm your Quarter account", title: "Finish creating your account.", intro: "Confirm this email address to open your Quarter business dashboard.", cta: "Confirm email", preview: "One step left before your Quarter dashboard." },
  invite: { subject: "Your Quarter invitation", title: "Your dashboard is waiting.", intro: "Accept this invitation to join your business on Quarter.", cta: "Accept invitation", preview: "You have been invited to Quarter." },
  magiclink: { subject: "Sign in to Quarter", title: "Your sign-in link.", intro: "Use this one-time link to sign in to your Quarter business dashboard.", cta: "Sign in", preview: "Your one-time Quarter sign-in link." },
  recovery: { subject: "Reset your Quarter password", title: "Choose a new password.", intro: "We received a request to reset the password for your Quarter account.", cta: "Reset password", preview: "Reset your Quarter password." },
  email_change: { subject: "Confirm your new Quarter email", title: "Confirm this email address.", intro: "Confirm the new email address for your Quarter account.", cta: "Confirm new email", preview: "Confirm your new Quarter email address." },
  reauthentication: { subject: "Your Quarter verification code", title: "Confirm it is you.", intro: "Enter this code to continue with the account change you asked for.", cta: "Open Quarter", preview: "Your Quarter verification code." },
};

export const quarterAuthSubject = (type: QuarterAuthType) => COPY[type].subject;

export function QuarterAuthEmail({ type, url, token }: { type: QuarterAuthType; url: string; token?: string }) {
  const copy = COPY[type];
  return (
    <QuarterEmail preview={copy.preview}>
      <Title>{copy.title}</Title>
      <Lead>{copy.intro}</Lead>
      {type === "reauthentication" && token ? <Code>{token}</Code> : <Action href={url}>{copy.cta}</Action>}
      <Note>This link or code is for you alone. If you did not ask for it, you can ignore this email and nothing changes.</Note>
    </QuarterEmail>
  );
}
