import type { ComponentType } from 'react'

export interface TemplateEntry {
  component: ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  displayName?: string
  previewData?: Record<string, any>
  /** Fixed recipient — overrides caller-provided recipientEmail when set. */
  to?: string
}

/**
 * Template registry — maps template names to their React Email components.
 * Import and register new templates here after creating them in this directory.
 */
import { template as backendRenewalReminder } from './backend-renewal-reminder'
import { template as paymentSuccess } from './payment-success'
import { template as paymentFailed } from './payment-failed'
import { template as subscriptionRenewalReminder } from './subscription-renewal-reminder'
import { template as subscriptionPaymentFailedFollowup } from './subscription-payment-failed-followup'
import { template as subscriptionExpired } from './subscription-expired'
import { template as waitlistConfirmation } from './waitlist-confirmation'
import { template as waitlistAnnouncement } from './waitlist-announcement'
import { template as waitlistInvite } from './waitlist-invite'
import { template as waitlistReferralMilestone } from './waitlist-referral-milestone'
import { template as cryptoPaymentConfirmed } from './crypto-payment-confirmed'
import { template as partnerLowBalance } from './partner-low-balance'
import { template as aiGatewayDown } from './ai-gateway-down'
import { template as customerSignInCode } from './customer-sign-in-code'
import { template as cryptoOrdersWaiting } from './crypto-orders-waiting'
import { template as cryptoSalesWaiting } from './crypto-sales-waiting'
import { template as quarterBusinessWelcome } from './quarter-business-welcome'
import { template as customerAlert } from './customer-alert'

export const TEMPLATES: Record<string, TemplateEntry> = {
  'backend-renewal-reminder': backendRenewalReminder,
  'payment-success': paymentSuccess,
  'payment-failed': paymentFailed,
  'subscription-renewal-reminder': subscriptionRenewalReminder,
  'subscription-payment-failed-followup': subscriptionPaymentFailedFollowup,
  'subscription-expired': subscriptionExpired,
  'waitlist-confirmation': waitlistConfirmation,
  'waitlist-announcement': waitlistAnnouncement,
  'waitlist-invite': waitlistInvite,
  'waitlist-referral-milestone': waitlistReferralMilestone,
  'crypto-payment-confirmed': cryptoPaymentConfirmed,
  'partner-low-balance': partnerLowBalance,
  'ai-gateway-down': aiGatewayDown,
  'customer-sign-in-code': customerSignInCode,
  'crypto-orders-waiting': cryptoOrdersWaiting,
  'crypto-sales-waiting': cryptoSalesWaiting,
  'quarter-business-welcome': quarterBusinessWelcome,
  'customer-alert': customerAlert,
}
