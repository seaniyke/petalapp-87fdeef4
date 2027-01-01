/**
 * Server-side rescue for builds the build service never picked up.
 *
 * The browser watchdog only runs while the builder tab is open. If the user
 * navigates away or locks their phone, a build that the builder silently
 * dropped used to sit until the stalled-build reaper failed it with
 * "The build service stopped responding." This worker retries it instead,
 * with the same retry budget and the same atomic claim, so a dropped build
 * heals itself with nobody watching.
 *
 * Auth: `x-petal-cron-secret` must match `BUILDER_SHARED_SECRET`.
 * Schedule: every minute (pg_cron).
 */
import { createFileRoute } from "@tanstack/react-router";
import { secretsMatch } from "@/server/rate-limit.server";
import { listStalledBuilds, retryStalledBuild } from "@/server/build-retry.server";
import { fetchBuilderActive, reconcileStalledBuild } from "@/server/build-reconcile.server";

/** Retry sooner than the browser watchdog would, but late enough that a
 *  healthy-but-quiet builder is never disturbed. */
const QUIET_MS = 150_000; // 2.5 minutes of silence
const MAX_PER_TICK = 5;

export async function handleBuildWatchdog(request: Request): Promise<Response> {
  const expected = process.env.BUILDER_SHARED_SECRET;
  const provided = request.headers.get("x-petal-cron-secret");
  if (!expected || !provided || !secretsMatch(provided, expected)) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Same tick also retries partner notifications whose receiver was down.
  const webhooks = await import("@/server/service-api.server")
    .then((m) => m.drainWebhookOutbox())
    .catch((e) => {
      console.error("[cron/build-watchdog] webhook outbox", e instanceof Error ? e.message : String(e));
      return null;
    });

  const collections = await import("@/server/rails/collections.server")
    .then((m) => m.drainCollectionReceipts())
    .catch(() => { console.error("[cron/build-watchdog] collection delivery unavailable"); return null; });
  await import("@/server/rails/wallet.server").then((m) => m.drainWalletEvents())
    .catch(() => { console.error("[cron/build-watchdog] wallet delivery unavailable"); });

  // Wallet payouts: unanswered ones are looked up, and an upgraded customer's old wallet is moved into their bank account.
  await import("@/server/rails/router.server").then((m) => m.sweepWalletPayouts())
    .catch(() => { console.error("[cron/build-watchdog] wallet payouts unavailable"); });

  // Quarter Connect: holds that ran out are released, queued payouts sent, unclear ones looked up, waiting payments checked.
  await import("@/server/rails/connect.server").then((m) => m.sweepConnect())
    .catch(() => { console.error("[cron/build-watchdog] connect pass unavailable"); });

  // Backing cash is returned before a withdrawn card credits the company's float.
  await Promise.all([import("@/server/rails/card-float.server"), import("@/integrations/supabase/client.server")])
    .then(([m, c]) => m.sweepCardWithdrawals(c.supabaseAdmin))
    .catch(() => { console.error("[cron/build-watchdog] card cash returns unavailable"); });

  // Bills, crypto sends and swaps whose request ended without an answer are looked up at the provider, never sent again.
  await import("@/server/rails/router.server").then((m) => m.sweepReservedSends())
    .catch(() => { console.error("[cron/build-watchdog] reserved payments unavailable"); });

  // Bills paid before the bank said what it really debited get their commission filled in here.
  const billCommissions = await Promise.all([import("@/server/rails/vas-commission.server"), import("@/server/rails/router.server"), import("@/integrations/supabase/client.server")])
    .then(([m, r, c]) => m.reconcileVasCommissions(c.supabaseAdmin, { records: r.vasRecords, collect: r.collectNgnFee }))
    .catch(() => { console.error("[cron/build-watchdog] bill commissions unavailable"); return null; });

  // Credit paid for by bank transfer whose alert never arrived is found and added here.
  const creditTopups = await Promise.all([import("@/server/rails/credit-topup.server"), import("@/integrations/supabase/client.server")])
    .then(([m, c]) => m.sweepCreditTopups(c.supabaseAdmin))
    .catch(() => { console.error("[cron/build-watchdog] credit top-ups unavailable"); return null; });

  // Rewards: deposits whose alert never arrived, moves to a bank account still waiting, and low-pool emails.
  await import("@/server/rails/router.server").then((m) => m.sweepRewards())
    .catch(() => { console.error("[cron/build-watchdog] rewards pass unavailable"); });

  // Quarter's emails for owners who are not looking: an own address that went live, and the monthly statement.
  const ownerNotices = await Promise.all([import("@/server/rails/owner-notice.server"), import("@/integrations/supabase/client.server")])
    .then(([m, c]) => m.sweepOwnerNotices(c.supabaseAdmin))
    .catch(() => { console.error("[cron/build-watchdog] owner notices unavailable"); return null; });

  // Live businesses pay a little credit for each day their customers used the app.
  await Promise.all([import("@/server/rails/cloud-day.server"), import("@/integrations/supabase/client.server")])
    .then(([m, c]) => m.sweepCloudDays(c.supabaseAdmin))
    .catch(() => { console.error("[cron/build-watchdog] app days unavailable"); });

  // Savings goals whose day has come open by themselves, and the cards paused for them are switched back on.
  await Promise.all([import("@/server/rails/savings.server"), import("@/integrations/supabase/client.server")])
    .then(([m, c]) => m.sweepSavings(c.supabaseAdmin))
    .catch(() => { console.error("[cron/build-watchdog] savings unavailable"); });

  // Products being built for businesses whose owners are not watching are moved on and their owners told.
  // The builder's private routes are refused on the address this job is called on, so it calls the primary one.
  await Promise.all([import("@/server/rails/product.server"), import("@/integrations/supabase/client.server"), import("@/server/internal-origin")])
    .then(([m, c, o]) => m.sweepProducts(c.supabaseAdmin, o.internalOrigin(request.url)))
    .catch(() => { console.error("[cron/build-watchdog] products unavailable"); });

  // Crypto orders that were paid for but are still waiting for coins are completed here.
  const cryptoOrders = await Promise.all([import("@/server/rails/crypto-orders.server"), import("@/integrations/supabase/client.server")])
    .then(([m, c]) => m.settleCryptoOrders(c.supabaseAdmin, new URL(request.url).origin))
    .catch(() => { console.error("[cron/build-watchdog] crypto orders unavailable"); return null; });

  // Crypto sold for naira that is still waiting to be paid, and crypto payment requests still waiting, are moved on here.
  await import("@/server/rails/router.server")
    .then((m) => m.sweepCryptoRamp(new URL(request.url).origin))
    .then(() => import("@/server/rails/wallet.server")).then((m) => m.drainWalletEvents())
    .catch(() => { console.error("[cron/build-watchdog] crypto wallet unavailable"); });

  const stalled = await listStalledBuilds(QUIET_MS, MAX_PER_TICK);
  if (stalled.length === 0) {
    return Response.json({ ok: true, checked: 0, retried: 0, webhooks, collections, cryptoOrders, creditTopups, ownerNotices, billCommissions });
  }

  // Ask the build service what it is actually doing before assuming the worst:
  // a build it still owns is alive, and one it finished without telling us can
  // often be resolved from the live deployment instead of being re-run.
  const active = await fetchBuilderActive();

  const outcomes: string[] = [];
  for (const build of stalled) {
    try {
      const reconciled = await reconcileStalledBuild(build, active);
      if (reconciled.outcome === "still_running" || reconciled.outcome === "recovered") {
        outcomes.push(reconciled.outcome);
        continue;
      }
      const result = await retryStalledBuild(build.id, {
        minStuckMs: QUIET_MS,
        source: "cron/build-watchdog",
      });
      outcomes.push(result.outcome);
    } catch (e) {
      console.error(
        "[cron/build-watchdog] retry threw",
        build.id,
        e instanceof Error ? e.message : String(e),
      );
      outcomes.push("error");
    }
  }

  console.info(`[cron/build-watchdog] ${outcomes.join(",")}`);
  return Response.json({
    ok: true,
    checked: stalled.length,
    retried: outcomes.filter((o) => o === "retried").length,
    failed: outcomes.filter((o) => o === "failed").length,
    webhooks, collections, cryptoOrders, creditTopups,
  });
}

export const Route = createFileRoute("/api/public/cron/build-watchdog")({
  server: {
    handlers: {
      POST: async ({ request }) => handleBuildWatchdog(request),
    },
  },
});
