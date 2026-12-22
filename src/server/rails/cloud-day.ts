/**
 * Running a business's app — pure rules, no I/O. A live business pays a small amount of credit for each day
 * (Lagos time) its customers use the app: a sign in or any money movement makes the day count, and a quiet day
 * is free. One charge per business per day, named by the day, so no path can charge a day twice.
 */
import { computeFee, fromUnits, type FeeRule } from "./economics";

const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar day in Lagos, as "2026-12-22". Lagos keeps one clock all year. */
export const lagosDay = (at: Date): string => new Date(at.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);

/** The days still looked at: yesterday and today, so a day that ended between two looks is never missed. */
export function cloudWindow(now: Date): { from: string; to: string } {
  return { from: lagosDay(new Date(now.getTime() - DAY_MS)), to: lagosDay(now) };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The name of one day's charge in a business's credit history, or null for anything that is not a day. */
export const cloudRef = (day: unknown): string | null => (typeof day === "string" && DAY.test(day) ? `cloud-${day}` : null);

/** Dollars of credit one used day costs under a rule, to a hundredth of a cent. */
export const cloudCharge = (rule: FeeRule): string => fromUnits(computeFee("0", rule), 4);
