export const AIRTIME_MIN_NGN = 100;
export const AIRTIME_MIN_MESSAGE = "Airtime purchases start from ₦100.";
/** Shared minimum for the app, partner API and practice mode. */
export function airtimeAmountAllowed(amount: string | number): boolean {
  const value = Number(amount);
  return Number.isFinite(value) && value >= AIRTIME_MIN_NGN;
}
