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
export const field = "h-12 w-full rounded-lg border-2 border-input bg-card px-3.5 text-base font-medium text-foreground outline-hidden transition-colors focus-visible:border-foreground";
export const primaryBtn = "inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 text-base font-bold text-primary-foreground transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.98] disabled:translate-y-0 disabled:opacity-50";
export const quietBtn = "inline-flex h-12 items-center justify-center rounded-lg border-2 border-foreground/25 px-5 text-base font-bold text-foreground transition-colors hover:border-foreground disabled:opacity-50";
export const panel = "rounded-[14px] bg-card p-6 sm:p-8";
