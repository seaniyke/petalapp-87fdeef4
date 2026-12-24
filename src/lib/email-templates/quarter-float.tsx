import * as React from 'react';
import { Action, Figure, Lead, Note, QuarterEmail, Rows, Title } from './quarter-kit';
export function QuarterFloatEmail(d: { businessName: string; low: boolean; amount: string; credited: string; fee: string; number: string; date: string; url: string }) {
  return <QuarterEmail preview={d.low ? `Your card float is low: ${d.amount}.` : `We received ${d.amount} for your card float.`} footnote={`You own the ${d.businessName} account on Quarter.`}>
    <Figure label={d.low ? 'Available float' : 'Received'} value={d.amount} unit={d.businessName} tone={d.low ? 'warn' : 'good'} />
    <Title>{d.low ? 'Your card float is low.' : 'Your float is topped up.'}</Title>
    <Lead>{d.low ? 'Add money to keep issuing and loading cards. Money already on your customers’ cards stays there.' : 'Your bank transfer is confirmed. The attached paid invoice is also your receipt.'}</Lead>
    {!d.low ? <Rows rows={[["Invoice", d.number], ["Received", d.amount], ["Fee", d.fee], ["Added to float", d.credited], ["Paid", d.date]]} /> : null}
    <Action href={d.url}>{d.low ? 'Add to your float' : 'Open your card float'}</Action>
    <Note>For card or float help, email ikemadu32@gmail.com.</Note>
  </QuarterEmail>;
}
