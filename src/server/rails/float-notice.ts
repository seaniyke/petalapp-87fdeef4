/** One stable invoice per verified receipt; money is always naira, never dollars. */
export const floatInvoiceNumber = (receiptId: string) => `QF-${receiptId.replace(/-/g, '').toUpperCase()}`;
export function floatNoticeDue(balance: unknown, threshold = 2000): boolean {
  if (balance === null || balance === undefined || balance === '') return false;
  const n = Number(balance);
  return Number.isFinite(n) && n < threshold;
}
export const floatRetryAt = (attempts: number, now: number) => new Date(now + Math.min(3600_000, 60_000 * 2 ** Math.min(attempts, 6))).toISOString();
