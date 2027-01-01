/**
 * Quarter's account emails to a business owner: own address is live, a cash-out was sent, a key was created or
 * switched off, and the monthly statement. Figures arrive already formatted; sent by
 * src/server/rails/owner-notice.server.ts.
 */
import * as React from "react";
import { Action, Figure, Lead, Note, QuarterEmail, Rows, Title } from "./quarter-kit";

const owns = (name: string) => `You are getting this because you own the ${name} account on Quarter.`;

export type AddressLive = { businessName: string; host: string; url: string; appUrl?: string | null };
export const addressLiveSubject = (d: Pick<AddressLive, "host">) => `${d.host} is live`;
export function QuarterAddressLiveEmail(d: AddressLive) {
  const app = d.appUrl && d.appUrl !== d.url ? d.appUrl : null;
  const bare = (u: string) => u.replace(/^https:\/\//, "");
  return (
    <QuarterEmail preview={`${d.businessName} is live at ${d.host}.`} footnote={owns(d.businessName)}>
      <Title>Your domain name is live.</Title>
      <Lead>{app ? `${d.businessName}'s website and app are open on your own domain name, with a secure connection. Here are your links.` : `${d.businessName}'s app now opens at ${d.host}, with a secure connection. You can share it with your customers.`}</Lead>
      <Rows rows={app ? [["Your website", bare(d.url)], ["Your app", bare(app)], ["Status", "Live and secure"]] : [["Domain name", d.host], ["Status", "Live and secure"]]} />
      <Action href={d.url}>{app ? "Open your website" : "Open your app"}</Action>
      <Note>What to do next: share your link with your customers, add your payout account under Money, and invite your team under Set up. Your Quarter link keeps working too, so nothing you already shared breaks.</Note>
    </QuarterEmail>
  );
}

export type DomainStuck = { businessName: string; businessId: string; host: string; paid: string | null; reason: string; url: string };
export const domainStuckSubject = (d: Pick<DomainStuck, "host">) => `${d.host} needs you`;
export function QuarterDomainStuckEmail(d: DomainStuck) {
  return (
    <QuarterEmail preview={`${d.businessName}'s domain name could not be finished automatically.`} footnote="You are getting this because you run Quarter.">
      <Title>A domain name needs you.</Title>
      <Lead>{`${d.businessName}'s domain name could not be finished automatically. Its owner only sees that it is being sorted out.`}</Lead>
      <Rows rows={[["Business", d.businessName], ["Business ID", d.businessId], ["Domain name", d.host], ...(d.paid ? [["Already paid", d.paid] as [string, string]] : []), ["Where it stopped", d.reason]]} />
      <Action href={d.url}>Open businesses</Action>
    </QuarterEmail>
  );
}

export type ProductStarted = { businessName: string; dashboard: string };
export const productStartedSubject = (d: Pick<ProductStarted, "businessName">) => `We have started building ${d.businessName}`;
export function QuarterProductStartedEmail(d: ProductStarted) {
  return (
    <QuarterEmail preview={`${d.businessName} is being built. We will email you when it is ready.`} footnote={owns(d.businessName)}>
      <Title>Your build has started.</Title>
      <Lead>{`We are building ${d.businessName} from your approved brief, with your financial services. We will email you the moment it is ready to view.`}</Lead>
      <Rows rows={[["Product", d.businessName], ["Status", "Building now"], ["Cost to build and try", "Free"]]} />
      <Action href={d.dashboard}>Open Quarter</Action>
      <Note>There is nothing you need to do. You can close Quarter and the build carries on.</Note>
    </QuarterEmail>
  );
}

export type ProductReady = { businessName: string; url: string; dashboard: string };
export const productReadySubject = (d: Pick<ProductReady, "businessName">) => `${d.businessName} is built and ready to view`;
export function QuarterProductReadyEmail(d: ProductReady) {
  return (
    <QuarterEmail preview={`${d.businessName}'s web app is ready. Open Quarter to view it.`} footnote={owns(d.businessName)}>
      <Title>Your web app is ready.</Title>
      <Lead>{`We finished building ${d.businessName} with your financial services. Open Quarter to view your product, try it out, and tell us what to change.`}</Lead>
      <Rows rows={[["Product", d.businessName], ["Status", "Ready to view"]]} />
      <Action href={d.dashboard}>Open Quarter to view your product</Action>
    </QuarterEmail>
  );
}

export type ProductChange = { businessName: string; words: string; made: boolean; reason: string | null; dashboard: string };
export const productChangeSubject = (d: Pick<ProductChange, "businessName" | "made">) => d.made ? `Your change to ${d.businessName} is live` : `${d.businessName} is as it was`;
export function QuarterProductChangeEmail(d: ProductChange) {
  return (
    <QuarterEmail preview={d.made ? `The change you asked for on ${d.businessName} is online.` : `Your change to ${d.businessName} was not made. Nothing else changed.`} footnote={owns(d.businessName)}>
      <Title>{d.made ? "Your change is live." : "Your website is as it was."}</Title>
      <Lead>{d.made ? "We made the change you asked for and checked it before putting it online. You can undo it from Quarter." : d.reason ?? "That change could not be made. Your website is as it was."}</Lead>
      <Rows rows={[["Product", d.businessName], ["You asked for", d.words]]} />
      <Action href={d.dashboard}>Open Quarter</Action>
    </QuarterEmail>
  );
}

export type ProductStuck = { businessName: string; businessId: string; reason: string; url: string };
export const productStuckSubject = (d: Pick<ProductStuck, "businessName">) => `${d.businessName}'s build needs you`;
export function QuarterProductStuckEmail(d: ProductStuck) {
  return (
    <QuarterEmail preview={`${d.businessName}'s product stopped building after three tries.`} footnote="You are getting this because you run Quarter.">
      <Title>A build needs you.</Title>
      <Lead>{`${d.businessName}'s product stopped after three tries. Its owner only sees that it is taking longer than usual.`}</Lead>
      <Rows rows={[["Business", d.businessName], ["Business ID", d.businessId], ["Where it stopped", d.reason]]} />
      <Action href={d.url}>Open businesses</Action>
    </QuarterEmail>
  );
}

export type CashOut = { businessName: string; amount: string; fee: string; account: string; accountName: string; date: string; reference: string; url: string };
export const cashOutSubject = (d: Pick<CashOut, "amount" | "businessName">) => `${d.amount} cash-out sent for ${d.businessName}`;
export function QuarterCashOutEmail(d: CashOut) {
  return (
    <QuarterEmail preview={`${d.amount} is on its way to ${d.accountName}.`} footnote={`${owns(d.businessName)} Keep it as your receipt.`}>
      <Figure label="Cash-out sent" value={d.amount} unit={`to ${d.accountName}`} tone="good" />
      <Title>Your earnings are on the way.</Title>
      <Lead>{`We sent your cash-out to your bank account. Most banks show it within a few minutes.`}</Lead>
      <Rows rows={[["Sent", d.amount], ["Fee", d.fee], ["To", d.accountName], ["Account", d.account], ["Date", d.date], ["Reference", d.reference]]} />
      <Action href={d.url}>View your earnings</Action>
      <Note>If you did not ask for this cash-out, reply to this email straight away.</Note>
    </QuarterEmail>
  );
}

export type CashOutFailed = { businessName: string; amount: string; account: string; accountName: string; date: string; reference: string; url: string; why: string; next: string };
export const cashOutFailedSubject = (d: Pick<CashOutFailed, "amount" | "businessName">) => `${d.amount} cash-out for ${d.businessName} was not sent`;
export function QuarterCashOutFailedEmail(d: CashOutFailed) {
  return (
    <QuarterEmail preview={`Your ${d.amount} cash-out was not sent. The money is back in your earnings.`} footnote={owns(d.businessName)}>
      <Figure label="Cash-out not sent" value={d.amount} unit="back in your earnings" tone="bad" />
      <Title>Your cash-out was not sent.</Title>
      <Lead>{`${d.why} Nothing left Quarter, and the ${d.amount} and its fee are available in your earnings again.`}</Lead>
      <Rows rows={[["Amount", d.amount], ["To", d.accountName], ["Account", d.account], ["Date", d.date], ["Reference", d.reference]]} />
      <Action href={d.url}>Open your earnings</Action>
      <Note>{d.next}</Note>
    </QuarterEmail>
  );
}

export type RewardsLow = { businessName: string; balance: string; url: string };
export const rewardsLowSubject = (d: Pick<RewardsLow, "businessName">) => `${d.businessName}'s rewards pool is running low`;
export function QuarterRewardsLowEmail(d: RewardsLow) {
  return (
    <QuarterEmail preview={`Your rewards pool holds ${d.balance}. Add to it so your customers keep earning.`} footnote={`${owns(d.businessName)} We send it once each time the pool runs low.`}>
      <Figure label="Rewards pool" value={d.balance} unit="left" tone="warn" />
      <Title>Your rewards pool is running low.</Title>
      <Lead>{`Rewards are paid from your pool. When it cannot cover a reward, that reward is skipped. Your customers' payments still go through as normal.`}</Lead>
      <Action href={d.url}>Add to your pool</Action>
      <Note>You can move money in from your earnings for free, or send it by bank transfer.</Note>
    </QuarterEmail>
  );
}

export type KeyChange = { businessName: string; change: "created" | "off"; mode: "test" | "live"; prefix: string; date: string; url: string };
export const keyChangeSubject = (d: Pick<KeyChange, "change" | "mode" | "businessName">) =>
  d.change === "created" ? `A new ${d.mode} key was created for ${d.businessName}` : `A ${d.mode} key was switched off for ${d.businessName}`;
export function QuarterKeyEmail(d: KeyChange) {
  const made = d.change === "created";
  return (
    <QuarterEmail preview={made ? `A new ${d.mode} key was created on your Quarter account.` : `A ${d.mode} key on your Quarter account was switched off.`} footnote={`${owns(d.businessName)} We send it every time a key changes, so you always know.`}>
      <Title>{made ? "A new key was created." : "A key was switched off."}</Title>
      <Lead>{made
        ? `A new ${d.mode} key was created for ${d.businessName}. ${d.mode === "live" ? "It can move real money, so keep it somewhere safe and never share it." : "It works with test money only."}`
        : `A ${d.mode} key for ${d.businessName} was switched off. Anything still using it has stopped working.`}</Lead>
      <Rows rows={[["Key starts with", `${d.prefix}…`], ["Kind", d.mode === "live" ? "Live" : "Test"], ["Date", d.date]]} />
      <Action href={d.url}>Review your keys</Action>
      <Note>{made ? "If this was not you, switch the key off now and change your password." : "If this was not you, change your password and check your other keys."}</Note>
    </QuarterEmail>
  );
}

export type Statement = { businessName: string; month: string; earned: string; payments: string; volume: string; lines: ReadonlyArray<readonly [string, string]>; url: string };
export const statementSubject = (d: Pick<Statement, "month" | "businessName">) => `${d.businessName}: your ${d.month} statement`;
export function QuarterStatementEmail(d: Statement) {
  return (
    <QuarterEmail preview={`${d.businessName} earned ${d.earned} in ${d.month}.`} footnote={`${owns(d.businessName)} We send it once a month, only when there was activity.`}>
      <Figure label={`Earned in ${d.month}`} value={d.earned} unit={`from ${d.payments}`} />
      <Title>{`Your ${d.month} statement.`}</Title>
      <Lead>{`Here is what ${d.businessName} earned last month. Only payments that went through are counted.`}</Lead>
      <Rows rows={[["Payments", d.payments], ["Money moved", d.volume], ...d.lines, ["You earned", d.earned]]} />
      <Action href={d.url}>See the full statement</Action>
      <Note>You can download every line as a file from the Earnings screen.</Note>
    </QuarterEmail>
  );
}

export type CustardAccount = { businessName: string; ownerEmail: string; businessId: string; url: string };
export const custardAccountSubject = (d: Pick<CustardAccount, "businessName">) => `${d.businessName} needs its business intelligence linked`;
export function QuarterCustardAccountEmail(d: CustardAccount) {
  return (
    <QuarterEmail preview={`${d.businessName}'s owner already has a Custard AI account.`} footnote={owns(d.businessName)}>
      <Title>{d.businessName} needs its business intelligence linked.</Title>
      <Lead>{`The owner of ${d.businessName} already has their own Custard AI account, so Custard AI did not open a new one. The owner has been asked, in their own Custard AI, to link that business. It links by itself the moment they agree; nothing is needed from you.`}</Lead>
      <Rows rows={[["Business", d.businessName], ["Owner", d.ownerEmail], ["Quarter reference", d.businessId]]} />
      <Action href={d.url}>Open Businesses</Action>
      <Note>Their dashboard keeps working with Quarter's own assistant until the link is made.</Note>
    </QuarterEmail>
  );
}

export type GoLive = { businessName: string; askedAt: string; url: string };
export const goLiveSubject = (d: Pick<GoLive, "businessName">) => `${d.businessName} asked to go live`;
export function QuarterGoLiveEmail(d: GoLive) {
  return (
    <QuarterEmail preview={`${d.businessName} wants their product in front of real customers.`} footnote={owns(d.businessName)}>
      <Title>{d.businessName} asked to go live.</Title>
      <Lead>{`${d.businessName} asked to open their product to real customers on ${d.askedAt}. Approve them from your dashboard, and their share of fees starts from that moment.`}</Lead>
      <Rows rows={[["Business", d.businessName], ["Asked", d.askedAt]]} />
      <Action href={d.url}>Open Businesses</Action>
      <Note>Nothing changes for them until you approve. Their preview stays as it is.</Note>
    </QuarterEmail>
  );
}
