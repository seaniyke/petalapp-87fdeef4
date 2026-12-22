import { Action, Lead, Note, QuarterEmail, Rows, Title } from "./quarter-kit";
export function QuarterTrialEmail(d: { businessName: string; expired: boolean; url: string; expires: string }) {
  return <QuarterEmail preview={d.expired ? "Your work is saved. Pay to reactivate your product." : "Your 14-day product preview ends soon."}>
    <Title>{d.expired ? "Your preview is paused." : "Two days left to explore."}</Title>
    <Lead>{d.expired ? `${d.businessName}'s 14-day trial has ended. Your product is saved; paying its launch price reactivates it.` : `Keep exploring ${d.businessName}, then pay its launch price when you are ready.`}</Lead>
    <Rows rows={[["Preview ends", new Date(d.expires).toLocaleString("en-GB", { timeZone: "Africa/Lagos" }) + " (Lagos)"]]} />
    <Action href={d.url}>{d.expired ? "Reactivate your product" : "Open your studio"}</Action>
    <Note>Your dashboard stays available. Existing customer accounts and money are not deleted.</Note>
  </QuarterEmail>;
}
