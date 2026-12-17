# Quarter Platform Plan: Credit Economics, Payout Identity Fallbacks, AI Usage & Custom Domains

## 1. Credit Units & Psychology (10x Multiplier)
- **Decouple 1:1 Dollar Parity**: Display all partner balances in **Credits** (e.g. `200.00 credits` instead of `$20.00`).
- **Multiplier**: $1.00 USD = 10 Credits.
- **Top-Up Experience**:
  - Top-up presets show credits first with dollar cost: `100 credits ($10)`, `200 credits ($20)`, `500 credits ($50)`, `1,000 credits ($100)` or custom credit amount.
  - Payment is made via bank transfer in Naira at the provider exchange rate.
- **Wording Cleanup**:
  - Remove "Credit pays for the identity checks on your customers" from the balance card and credit screen.
  - Show clean activity deductions: e.g. `-1.20 credits · Customer BVN verified`.

## 2. Multi-Option Payout Identity Verification (No-Stuck Fallback Flow)
To ensure no business owner is blocked if they no longer have their BVN-registered phone number:
- **Primary / Fastest (NUBAN Match)**: Safe Haven `/transfers/name-enquiry` resolves account name instantly without OTP. If it matches their registered company/sole proprietor name, it approves immediately with zero friction.
- **Step 1: BVN via Safe Haven (`/identity/v2`)**: User enters BVN, Safe Haven sends SMS OTP. When confirmed, saves verified owner name.
- **Step 2: Virtual NIN (vNIN) Fallback**: "Can't get BVN OTP? Use vNIN". User dials `*346*3*NIN*AgentCode#` on their current phone or opens NIMC app to get a 16-digit vNIN. Safe Haven verifies instantly without sending an SMS OTP.
- **Step 3: ID Card & Liveness Selfie via Didit**: "Verify with Government ID". Launches the existing Didit biometric session. Scans NIN slip, driver's licence, voter card, or passport with a 3-second face match. Extracts verified legal name without any telecom dependency.
- **Deduction**: Charge the partner's credit only upon verified success (e.g. 1.20 credits for BVN/vNIN lookup; 7.50 credits for Didit ID+Selfie).

## 3. Cloudflare for SaaS Custom Domains
- **Partner Settings**: Dedicated "Custom Domain" section under Settings.
- **Configuration Flow**:
  1. Partner enters their desired subdomain (e.g. `bank.monex.com`).
  2. Quarter calls Cloudflare Custom Hostnames API (`src/server/cloudflare-saas.server.ts`).
  3. Displays required DNS records:
     - `CNAME`: `bank` -> `custom.usequarter.com`
     - `TXT`: `_cf-custom-hostname.bank` -> verification token
  4. Real-time status polling (Pending -> Active) with automatic SSL issuance via Cloudflare edge.

## 4. Custard AI Support (John & Chief of Staff) Metering & 50% Margin
- **Free Monthly Allowance**: 5 free assistant sessions / voice minutes per partner per month.
- **50% Markup Post-Allowance**:
  - Incoming Custard webhook (`custard.reserve.covered`) supplies wholesale model inference cost.
  - Quarter adds a 50% markup and deducts the credit equivalent from the partner ledger under `support`.
  - Non-blocking: conversations never cut off mid-sentence; balances can temporarily buffer negative until next payout or top-up.

## Technical Details
- `src/server/rails/partner-credit.ts`: Add `credits` formatter (1 USD = 10 Credits), update line labels.
- `src/server/rails/console.server.ts` & `src/server/rails/router.server.ts`: Add VNIN support to identity verification routes; hook Didit owner payout resolution.
- `src/components/quarter/AddCredit.tsx` & `src/routes/dashboard.credit.tsx`: Rebrand all UI amounts to Credits with presets (100, 200, 500, 1,000 credits).
- `src/components/quarter/PayoutAccount.tsx`: Multi-step verification accordion (NUBAN -> BVN OTP -> vNIN -> Didit ID).
- `src/server/rails/custom-domain.server.ts` & `src/components/quarter/Settings.tsx`: Wire Cloudflare SaaS custom hostname management.
