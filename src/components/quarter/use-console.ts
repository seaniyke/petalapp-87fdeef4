import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/lib/auth";
import { getQuarterConsole } from "@/lib/quarter-console.functions";

const layout = getRouteApi("/dashboard");

/** The business the dashboard is showing, as the server decided it for the signed-in person. */
export function useQuarterConsole() {
  const { user, isReady } = useAuth();
  const { partner } = layout.useSearch();
  const load = useServerFn(getQuarterConsole);
  const query = useQuery({
    queryKey: ["quarter-console", user?.id ?? null, partner ?? null],
    queryFn: () => load({ data: partner ? { partner } : {} }),
    enabled: isReady && Boolean(user),
    staleTime: 15_000,
  });
  /** What every dashboard call sends to say which business it is about. */
  const scope: { partner?: string } = partner ? { partner } : {};
  return { ...query, scope, signedIn: isReady && Boolean(user), authReady: isReady };
}

export const naira = (v: unknown) => `₦${Number(v ?? 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const when = (v: unknown) => (typeof v === "string" && v ? new Date(v).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
export const field = "h-12 w-full rounded-xl border border-input bg-card px-4 text-base text-foreground outline-hidden transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-foreground focus-visible:ring-4 focus-visible:ring-foreground/10";
export const primaryBtn = "inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.98] disabled:translate-y-0 disabled:opacity-40";
export const quietBtn = "inline-flex h-11 items-center justify-center rounded-lg bg-muted px-4 text-[15px] font-semibold text-foreground transition-colors hover:bg-foreground/10 disabled:opacity-40";
export const panel = "qd-card";
/** A section heading and the one line under it. */
export const heading = "font-display text-[19px] font-semibold tracking-[-0.02em] text-foreground";
export const hint = "mt-1 text-sm text-muted-foreground";
export const label = "block text-sm font-medium text-foreground";
