import * as React from 'react';
import { QuarterFloatEmail } from '@/lib/email-templates/quarter-float';
import { deliver } from './credit-email.server';
import { ownerAddress } from './owner-email.server';
import { lagosDate, nairaText } from './credit-alert';
import { invoicePdf, toBase64 } from './invoice-pdf';
import { floatInvoiceNumber, floatNoticeDue, floatRetryAt } from './float-notice';

/** Durable event records survive a failed sender or worker. Email never changes the confirmed payment. */
export async function sweepFloatNotices(sb: any, now = new Date()): Promise<number> {
  // Existing watchdog only; no additional scheduled job. Atomic state prevents duplicate dip notices.
  const { error: checkError } = await sb.rpc('quarter_check_float_notices');
  if (checkError) console.warn('[quarter-float] balance notice check failed', checkError.code);
  const { data: rows, error } = await sb.from('quarter_float_notices').select('*').eq('status', 'pending').lte('next_at', now.toISOString()).order('next_at').order('id').limit(10);
  if (error) return 0;
  let count = 0;
  for (const row of rows ?? []) {
    try {
      const owner = await ownerAddress(sb, row.partner_id);
      if (!owner) throw new Error('owner_unavailable');
      const low = row.kind === 'low', f = row.facts;
      let balance = f.balance;
      if (low) {
        const { data: customer, error: ce } = await sb.from('rails_customers').select('id').eq('partner_id', row.partner_id).eq('pooled', true).maybeSingle();
        if (ce || !customer) throw new Error('float_unavailable');
        const { data: live, error: be } = await sb.rpc('rails_pooled_balance', { p_customer: customer.id });
        if (be || live == null) throw new Error('balance_unavailable');
        if (!floatNoticeDue(live, Number(f.threshold))) {
          await sb.from('quarter_float_notices').update({ status: 'cancelled' }).eq('id', row.id);
          continue;
        }
        balance = live;
      }
      const number = low ? '' : floatInvoiceNumber(f.receipt_id);
      const url = `${(process.env['QUARTER_DASHBOARD_ORIGIN'] || 'https://usequarter.com').replace(/\/+$/, '')}/dashboard/cards`;
      const data = { businessName: owner.name, low, amount: nairaText(low ? Math.max(0, Number(balance)) : f.amount), credited: low ? '' : nairaText(f.credited), fee: low ? '' : nairaText(f.fee), number, date: low ? '' : lagosDate(f.paid_at), url };
      const attachments = low ? undefined : [{ filename: `${number}.pdf`, content: toBase64(invoicePdf({ number, issued: data.date, status: 'paid', paidOn: data.date, billedTo: { name: owner.name, lines: [owner.to] }, items: [{ title: 'Company card float top-up', detail: `Added to float: NGN ${f.credited}. Fee: NGN ${f.fee}.`, amount: `NGN ${Number(f.amount).toFixed(2)}` }], total: `NGN ${Number(f.amount).toFixed(2)}`, payUrl: url, currencyLabel: 'Nigerian naira' })) }];
      const { data: previous, error: previousError } = await sb.from('quarter_email_messages').select('status').eq('reference', row.reference).maybeSingle();
      if (previousError) throw new Error('email_record_unavailable');
      const alreadySent = ['accepted', 'delivered', 'sent'].includes(previous?.status);
      const ok = alreadySent || await deliver(owner.to, row.partner_id, row.reference, low ? `${owner.name}: your card float is low` : `${owner.name}: float receipt and paid invoice ${number}`, React.createElement(QuarterFloatEmail, data), 'billing', attachments);
      if (!ok) throw new Error('sender_unavailable');
      const { error: saveError } = await sb.from('quarter_float_notices').update({ status: 'sent' }).eq('id', row.id).eq('status', 'pending');
      if (saveError) throw new Error('notice_save_failed');
      count++;
    } catch (e) {
      console.warn('[quarter-float] email retry', e instanceof Error ? e.message : 'unknown');
      await sb.from('quarter_float_notices').update({ attempts: row.attempts + 1, next_at: floatRetryAt(row.attempts + 1, now.getTime()) }).eq('id', row.id).eq('status', 'pending');
    }
  }
  return count;
}
