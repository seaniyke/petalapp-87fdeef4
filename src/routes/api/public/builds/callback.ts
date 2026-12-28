/**
 * Webhook called by the Railway builder when a build finishes (or fails).
 *
 * The builder signs every callback with HMAC-SHA256 using BUILDER_SHARED_SECRET.
 * We verify the signature before doing anything with the body — see
 * `src/server/builder.server.ts` for the matching `signRequest()` helper used
 * in the outgoing direction.
 *
 * URL: /api/public/builds/callback (under /api/public/* so platform auth
 *      doesn't shield it from Railway).
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  allBlockingDefectsAreTransientEdge,
  
  sanitizeVerificationDefects,
} from "@/lib/verification-report";
import { classifyBuildFailure, isInfrastructureBuildError } from "@/lib/friendly-errors";
import { verifySignature } from "@/server/builder.server";
import { judgeDefects } from "@/server/defect-judge.server";
import { routeJudgedDefects, summarizeRouting } from "@/server/agents/qa-board";

import { probeDeployedUrl } from "@/server/deploy-verify.server";
import { scoreVisualQA } from "@/server/visual-qa.server";
import { scoreCraftQA, type CraftContract } from "@/server/craft-qa.server";
import { recordBuildOutcome } from "@/server/turn-completion.server";
import { evaluateReadiness } from "@/server/readiness.server";
import { loadCasesForBuild } from "@/server/test-results.server";
import { runBackendAcceptance } from "@/server/backend-acceptance.server";
import { backendAcceptanceEnabled } from "@/server/completion-flags.server";
import { attachBuildEconomics, syncTurnCosts } from "@/server/turn-economics.server";
import { warmProjectThumbnail } from "@/server/project-thumbnail.server";
import { PRE_READY_BUDGET_MS } from "@/lib/build-callback-budget";

/**
 * Pull the committed design contract for a project so craft QA judges the app
 * against what Kimble promised to build, not against generic taste. Missing
 * intelligence is fine — the reviewer falls back to general craft standards.
 */
async function loadCraftContract(projectId: string): Promise<CraftContract | null> {
  try {
    const { loadPic } = await import("@/server/pic/pic-store.server");
    const stored = await loadPic(projectId);
    const pic = stored?.pic;
    if (!pic) return null;
    const design = pic.design;
    return {
      productName: pic.understanding?.domain ?? null,
      summary: pic.understanding?.summary ?? null,
      palette: design
        ? [design.colors?.primary, design.colors?.accent, design.colors?.background]
            .map((role) => role?.light)
            .filter((c): c is string => typeof c === "string" && c.length > 0)
        : null,
      typography: design
        ? `${design.typography?.displayFont ?? ""} / ${design.typography?.bodyFont ?? ""}`.trim()
        : null,
      personality: design?.direction ?? null,
    };
  } catch {
    return null;
  }
}


/**
 * Browser-verification report. Kept loose on purpose: the builder owns the
 * shape, and a schema mismatch must never reject an otherwise-good callback.
 */
const VerificationSchema = z
  .object({
    ok: z.boolean(),
    baseUrl: z.string().max(500).optional(),
    durationMs: z.number().optional(),
    routes: z.array(z.record(z.string(), z.unknown())).max(40).optional(),
    auth: z.record(z.string(), z.unknown()).optional(),
    flows: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
    defects: z.array(z.string().max(1000)).max(60).optional(),
    visual: z
      .array(
        z.object({
          path: z.string().max(200),
          width: z.number(),
          image: z.string().max(2_000_000),
        }),
      )
      // Keep this aligned with builder/src/verify.ts VISUAL_MAX_SHOTS.
      // Three widths across four routes is the normal quality-review payload.
      .max(12)
      .optional(),
    skipped: z.string().max(500).optional(),
  })
  .passthrough();

/** Optional build-stage timings the builder reports for economics. */
const TimingsSchema = z
  .object({
    jobId: z.string().max(200),
    installMs: z.number().nonnegative(),
    compileMs: z.number().nonnegative(),
    browserMs: z.number().nonnegative(),
    deployMs: z.number().nonnegative(),
    turnId: z.string().max(200),
  })
  .partial()
  .optional();

const CallbackSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    buildId: z.string().uuid(),
    projectId: z.string().uuid(),
    url: z.string().url().max(500),
    verification: VerificationSchema.optional(),
    timings: TimingsSchema,
  }),
  z.object({
    status: z.literal("failed"),
    buildId: z.string().uuid(),
    projectId: z.string().uuid(),
    errorMessage: z.string().min(1).max(2000),
    logs: z.string().max(8000).optional(),
    // Present when the pre-deploy browser check is what stopped the build.
    // Carries the exact defects so a repair can be aimed at them.
    verification: VerificationSchema.optional(),
    /** True when the site had already gone live before the failure. */
    deployed: z.boolean().optional(),
    timings: TimingsSchema,
  }),

]);

export async function handleBuildCallback(request: Request): Promise<Response> {
  const sharedSecret = process.env.BUILDER_SHARED_SECRET;
  if (!sharedSecret) {
    console.error("BUILDER_SHARED_SECRET missing");
    return new Response("Server misconfigured", { status: 500 });
  }

  // Read body as text so we can verify the signature byte-for-byte.
  const rawBody = await request.text();
  const timestamp = request.headers.get("x-petal-timestamp");
  const signature = request.headers.get("x-petal-signature");

  if (!verifySignature(sharedSecret, rawBody, timestamp, signature)) {
    console.warn("Builder callback rejected: invalid signature");
    return new Response("Invalid signature", { status: 401 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const result = CallbackSchema.safeParse(parsed);
  if (!result.success) {
    console.warn("Builder callback rejected: invalid body", result.error.flatten());
    return new Response("Invalid body", { status: 400 });
  }
  const payload = result.data;

  // Make sure the build row actually belongs to the claimed project.
  // Defends against a compromised builder or a bug that scrambles ids.
  const { data: existingRow } = await supabaseAdmin
    .from("project_builds")
    .select("id, project_id, created_at, project_revision, status, operation_id, turn_id")
    .eq("id", payload.buildId)
    .maybeSingle();
  const existing = existingRow as
    | { id: string; project_id: string; created_at: string | null; project_revision: number | null; status: string; operation_id: string | null; turn_id: string | null }
    | null;
  if (!existing) {
    console.warn("Builder callback for unknown build", payload.buildId);
    // Acknowledge so Railway doesn't retry forever.
    return new Response("ok", { status: 200 });
  }
  if (existing.project_id !== payload.projectId) {
    console.warn("Builder callback project mismatch", payload.buildId);
    return new Response("Project mismatch", { status: 400 });
  }
  // Identity is fixed at build creation. A callback that names a different
  // turn than the build was created for is rejected, never re-attributed.
  const reportedTurn = typeof payload.timings?.turnId === "string" ? payload.timings.turnId : null;
  if (reportedTurn && existing.turn_id && reportedTurn !== existing.turn_id) {
    console.warn(`[builds/callback] identity mismatch build=${payload.buildId}`);
    return new Response("Identity mismatch", { status: 400 });
  }
  // ONE outcome decision (src/lib/build-outcome.ts): terminal success wins,
  // duplicates are no-ops, stale/out-of-order failures never refund.
  const { decideBuildOutcome } = await import("@/lib/build-outcome");
  const { data: projRow } = await supabaseAdmin
    .from("projects")
    .select("revision")
    .eq("id", payload.projectId)
    .maybeSingle();
  let siblingReady = false;
  if (existing.project_revision != null) {
    const { count } = await supabaseAdmin
      .from("project_builds")
      .select("id", { count: "exact", head: true })
      .eq("project_id", payload.projectId)
      .eq("project_revision", existing.project_revision)
      .eq("status", "ready")
      .neq("id", payload.buildId);
    siblingReady = (count ?? 0) > 0;
  }
  const outcome = decideBuildOutcome({
    existingStatus: existing.status,
    incoming: payload.status,
    buildRevision: (existing.project_revision as number | null) ?? null,
    projectRevision: (projRow?.revision as number | undefined) ?? null,
    siblingReadyForRevision: siblingReady,
    deployed: payload.status === "failed" ? payload.deployed : true,
    errorMessage: payload.status === "failed" ? payload.errorMessage : undefined,
  });
  void recordBuildTimings(payload, outcome.failureClass);
  if (!outcome.apply) {
    console.warn(`[builds/callback] ignored callback build=${payload.buildId}: ${outcome.reason}`);
    if (existing.operation_id) void noteStaleCallback(existing.operation_id);
    return new Response("ok", { status: 200 });
  }
  // Operation settlement follows the one outcome decision. The DB refuses
  // invalid moves, so a late event cannot reopen a READY/SETTLED operation.
  if (existing.operation_id) {
    const { advanceOperation } = await import("@/server/operations.server");
    const opId = existing.operation_id;
    const reportClass =
      outcome.failureClass === "verification" ? "verification_only"
      : outcome.failureClass === "infrastructure" ? "infrastructure"
      : outcome.failureClass === "source" || outcome.failureClass === "deployment" ? "customer_outcome"
      : null;
    if (outcome.reason === "stale revision") {
      // A superseded revision's result never settles the operation.
    } else if (payload.status === "ready" || !outcome.refundAllowed) {
      void advanceOperation(opId, "READY", { build_revision: existing.project_revision, outcome: "delivered", failure_class: reportClass })
        .then(() => advanceOperation(opId, "SETTLED"));
    } else {
      void advanceOperation(opId, "FAILED", { failure_class: reportClass, outcome: "failed" });
    }
  }

  // Internal economics: how long this build occupied the builder, and how
  // long the browser check ran. Used to value build compute per request.
  const buildMs = existing.created_at
    ? Date.now() - new Date(existing.created_at).getTime()
    : null;
  const verifyMs =
    typeof payload.verification?.durationMs === "number"
      ? payload.verification.durationMs
      : null;
  // Exact link only: the build's own turn id. No turn id → attribution unknown.
  if (existing.turn_id) {
    void attachBuildEconomics({
      turnId: existing.turn_id,
      projectId: payload.projectId,
      buildId: payload.buildId,
      buildMs,
      verifyMs,
      result: payload.status === "ready" ? "ready" : "failed",
    }).then(() => syncTurnCosts(existing.turn_id as string));
  } else {
    console.info(`[builds/callback] build=${payload.buildId} attribution unknown (no operation)`);
  }

  // REVISION IDENTITY — only a build of the project's CURRENT code revision
  // may affect current readiness, the current build pointer, turn outcome,
  // automatic repair or retries. A late result for an older (or unknown,
  // legacy) revision is recorded as history with its stale reason and
  // nothing else. Publishing reads the same rule.
  {
    const { data: proj } = await supabaseAdmin
      .from("projects")
      .select("revision")
      .eq("id", payload.projectId)
      .maybeSingle();
    const { buildRevisionStatus, staleReasonText } = await import("@/lib/build-revision");
    const rs = proj ? buildRevisionStatus(existing, proj) : null;
    if (rs && !rs.current) {
      const reason = staleReasonText(rs);
      const failedMsg =
        payload.status === "failed"
          ? (payload.logs ? `${payload.errorMessage}\n\n--- logs ---\n${payload.logs}` : payload.errorMessage).slice(0, 8000)
          : null;
      await supabaseAdmin
        .from("project_builds")
        .update({
          status: payload.status,
          dist_path: payload.status === "ready" ? payload.url : null,
          error_message: failedMsg,
          ready_at: new Date().toISOString(),
          stale_reason: reason,
          ...(payload.verification ? { verification: { ...payload.verification, stale: true } as never } : {}),
        })
        .eq("id", payload.buildId);
      // A stale result never triggers a refund on its own (build-outcome.ts).
      console.info(
        `[revision] stale build result ignored for readiness build=${payload.buildId} status=${payload.status} build_revision=${rs.buildRevision ?? "unknown"} project_revision=${rs.projectRevision} reason=${rs.reason}`,
      );
      return new Response("ok", { status: 200 });
    }
  }

  if (payload.status === "ready") {
    // The build service waits CALLBACK_ACK_TIMEOUT_MS for our answer and the
    // host cancels this request when it hangs up. The AI reviews below must
    // fit inside PRE_READY_BUDGET_MS or the live site is never recorded as
    // ready (every retry was cancelled the same way). Out of time, they fall
    // back to their deterministic verdicts.
    const preReady = AbortSignal.timeout(PRE_READY_BUDGET_MS);
    // AI Generation Bible §8 — the builder's own "ready" is a claim, not
    // evidence. Fetch the URL we are about to advertise as live and confirm
    // it serves a real app. A failed probe becomes an honest build failure;
    // crucially we do NOT repoint `latest_build_id`, so the last known-good
    // preview survives.
    const probe = await probeDeployedUrl(payload.url);
    // The live-site check goes through the ONE build decision like every
    // other outcome; there is no separate status path for it.
    const { decideBuildStatus: decideProbe } = await import("@/lib/build-status");
    const probeDecision = probe.ok
      ? null
      : decideProbe({
          built: true,
          deployProbeOk: false,
          blockingDefects: [],
          blockingIsEdgeNoiseOnly: false,
          hasPlaceholderFiles: false,
        });
    if (probeDecision && probeDecision.status === "failed") {
      console.warn(
        `[builds/callback] deploy verification failed for ${payload.buildId}: ${probe.reason} (${probe.status ?? "no status"})`,
      );
      await supabaseAdmin
        .from("project_builds")
        .update({
          status: probeDecision.status,
          dist_path: payload.url,
          error_message: `${probe.message} Kimble kept your previous preview live instead of shipping a broken one.`,
        })
        .eq("id", payload.buildId);
      await refundRolledBackBuild(payload.projectId, payload.buildId);
      await recordBuildOutcome({
        projectId: payload.projectId,
        buildId: payload.buildId,
        shipped: false,
        blockingDefects: [`The deployed app did not respond correctly: ${probe.reason}`],
        reason: "deploy probe failed",
      });
      return new Response("ok", { status: 200 });
    }

    // Visual QA — score the deployed screenshots with a vision model and fold
    // what it sees into the same defect list the repair loop already reads.
    // The images themselves are never persisted (they are megabytes of base64).
    //
    // Craft QA (Engine 3.0, phase 5) runs alongside it against the committed
    // design contract: "is this broken?" and "does this look designed?" are
    // different questions and a single reviewer answers both badly. Craft
    // findings are advisory by construction — they queue polish, never a
    // rollback.
    let visualDefects: string[] = [];
    let visualChecked = false;
    if (payload.verification?.visual?.length) {
      const shots = payload.verification.visual;
      // Only the "is it broken?" check can block shipping, so only it runs
      // before the preview goes live. Craft review is advisory — it runs
      // after the build is marked ready (see below) and joins the defect list
      // for the polish pass without delaying the first usable result.
      const broken = await scoreVisualQA({ shots, projectId: payload.projectId, signal: preReady }).catch(
        () => [] as string[],
      );
      visualChecked = !preReady.aborted;
      if (!visualChecked) {
        console.warn(`[builds/callback] visual QA skipped (time budget) for ${payload.buildId}`);
      }
      visualDefects = [...broken];
      if (visualDefects.length) {
        console.warn(
          `[builds/callback] visual QA found ${broken.length} defect(s) for ${payload.buildId}`,
        );
      }
    }


    const verification = payload.verification
      ? (() => {
          const { visual: _shots, ...rest } = payload.verification;
          const defects = sanitizeVerificationDefects([
            ...(payload.verification.defects ?? []),
            ...visualDefects,
          ]);
          return {
            ...rest,
            visualChecked,
            defects,
            ok: defects.length === 0,
          };
        })()
      : null;

    // Phase 4 — backend acceptance. The browser check proves pages render;
    // this proves the app's own database queries actually work with the key
    // it ships with. Findings join the same defect list the judge consumes.
    const acceptance = backendAcceptanceEnabled()
      ? await runBackendAcceptance({ projectId: payload.projectId })
      : { defects: [], evidence: [], ran: false };
    if (acceptance.ran && verification) {
      verification.defects = sanitizeVerificationDefects([
        ...verification.defects,
        ...acceptance.defects,
      ]);
      verification.ok = verification.defects.length === 0;
      (verification as Record<string, unknown>).backendAcceptance = {
        defects: acceptance.defects,
        evidence: acceptance.evidence,
      };
    }

    // A successful upload is only a candidate. Blank routes, uncaught errors,
    // and failed required flows fail closed so consumers that ask for the last
    // healthy build keep showing the previous working preview. Visual-only
    // craft findings remain attached for a later polish pass without taking a
    // functioning app offline.
    // Severity is judged semantically (W2) with the regex partition as the
    // deterministic prior and fallback — see `defect-judge.server.ts`.
    const partitioned = await judgeDefects({
      defects: verification?.defects ?? (acceptance.ran ? acceptance.defects : undefined),
      projectId: payload.projectId,
      signal: preReady,
    });
    console.info(
      `[builds/callback] severity tier=${partitioned.tier} blocking=${partitioned.blocking.length} visual=${partitioned.visual.length} advisory=${partitioned.advisory.length} for ${payload.buildId}`,
    );

    // Phase E — QA board: give every finding an owning layer plus a scoped
    // repair brief, so a repair round targets the layer that owns the defect
    // instead of re-deriving the problem class from a flat list of strings.
    const routing = routeJudgedDefects(partitioned);
    if (routing.defects.length) console.info(summarizeRouting(routing));
    if (verification && routing.defects.length) {
      (verification as Record<string, unknown>).defectRouting = {
        defects: routing.defects,
        blockingOwners: routing.blockingOwners,
        byOwner: routing.byOwner,
        brief: routing.brief,
      };
    }

    if (partitioned.noise.length > 0 && verification) {
      console.warn(
        `[builds/callback] judge dropped ${partitioned.noise.length} checker-artefact finding(s) for ${payload.buildId}`,
      );
      verification.defects = verification.defects.filter(
        (defect) => !partitioned.noise.includes(defect),
      );
      verification.ok = verification.defects.length === 0;
    }
    // The browser check can run while the hosting edge is still propagating,
    // producing 52x on every route. Kimble's own probe above already fetched
    // this exact URL and got a real app, so an all-edge-transient report is
    // inconclusive, not a build failure — never fail a healthy deploy on it.
    const edgeNoiseOnly = allBlockingDefectsAreTransientEdge(partitioned.blocking);

    if (edgeNoiseOnly) {
      console.warn(
        `[builds/callback] ignoring ${partitioned.blocking.length} transient edge finding(s) for ${payload.buildId}; server probe succeeded`,
      );
      if (verification) {
        verification.defects = verification.defects.filter(
          (defect) => !partitioned.blocking.includes(defect),
        );
        verification.ok = verification.defects.length === 0;
      }
    }
    // Incomplete generation (an import-resolver stand-in still saved) can
    // never be ready, whatever the browser saw.
    const { count: placeholderCount } = await supabaseAdmin
      .from("project_files")
      .select("path", { count: "exact", head: true })
      .eq("project_id", payload.projectId)
      .like("content", "%Auto-generated stub by % import-resolver%");
    const { decideBuildStatus } = await import("@/lib/build-status");
    const decision = decideBuildStatus({
      built: true,
      deployProbeOk: true,
      blockingDefects: partitioned.blocking,
      blockingIsEdgeNoiseOnly: edgeNoiseOnly,
      hasPlaceholderFiles: (placeholderCount ?? 0) > 0,
    });
    if (decision.status === "failed") {
      const message = [
        decision.reason === "incomplete generation"
          ? "The deployment completed, but the app is incomplete — some files are missing."
          : "The deployment completed, but Kimble's browser check found a runtime failure.",
        ...partitioned.blocking.slice(0, 8).map((defect) => `- ${defect}`),
        "Kimble kept the previous healthy preview live.",
      ].join("\n");
      const { error: rejectedCandidateError } = await supabaseAdmin
        .from("project_builds")
        .update({
          status: "failed",
          dist_path: payload.url,
          error_message: message.slice(0, 8000),
          ready_at: new Date().toISOString(),
          verification: verification as never,
        })
        .eq("id", payload.buildId);
      if (rejectedCandidateError) {
        console.error(
          "Builder callback could not reject browser-broken build",
          rejectedCandidateError.message,
        );
        return new Response("Could not save build status", { status: 503 });
      }
      await refundRolledBackBuild(payload.projectId, payload.buildId);
      await recordBuildOutcome({
        projectId: payload.projectId,
        buildId: payload.buildId,
        shipped: false,
        blockingDefects: partitioned.blocking,
        reason: decision.reason,
      });
      return new Response("ok", {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }

    const { error: buildUpdateError } = await supabaseAdmin
      .from("project_builds")
      .update({
        status: "ready",
        dist_path: payload.url,
        error_message: null,
        ready_at: new Date().toISOString(),
        // Null when the build predates verification or the plan was empty.
        // `evidence` is the human-readable proof Kimble reports back to the
        // user: "completed" without proof is exactly the claim we stopped
        // trusting from the builder.
        verification: verification
          ? ({
              ...verification,
              // Runtime-safe visual findings do not take the deployment
              // offline, but they must remain actionable so the existing
              // silent repair loop actually consumes the craft review.
              ok: partitioned.visual.length === 0,
              evidence: buildEvidence(verification),
            } as never)
          : null,
      })
      .eq("id", payload.buildId);
    if (buildUpdateError) {
      console.error("Builder callback could not mark build ready", buildUpdateError.message);
      return new Response("Could not save build status", { status: 503 });
    }

    // Always point the project at its newest build so the UI shows it.
    const { data: repointed, error: projectUpdateError } = await supabaseAdmin
      .from("projects")
      .update({ latest_build_id: payload.buildId })
      .eq("id", payload.projectId)
      // Compare-and-set on the code revision: if a newer revision committed
      // since the check above, this build must not become the current one.
      .eq("revision", Number(existing.project_revision))
      .select("id");
    if (projectUpdateError) {
      console.error("Builder callback could not update project build", projectUpdateError.message);
      return new Response("Could not save project status", { status: 503 });
    }
    if (!repointed || repointed.length === 0) {
      await supabaseAdmin
        .from("project_builds")
        .update({ stale_reason: `project moved past revision ${existing.project_revision} while this build finished` })
        .eq("id", payload.buildId);
      console.info(`[revision] stale build result ignored for readiness build=${payload.buildId} build_revision=${existing.project_revision} reason=superseded_during_callback`);
      return new Response("ok", { status: 200 });
    }

    // Capture the app's preview image once, now that it is live, so gallery
    // and project cards never render a screenshot on demand. Best-effort: if
    // the worker cuts this short, the cron sweep backfills it.
    warmProjectThumbnail(payload.projectId, payload.buildId);

    // Custard AI projects (service-account owned) go live on their address
    // automatically once a ready build of the current revision lands.
    try {
      const { loadOwnedProject } = await import("@/server/service-api.server");
      if (await loadOwnedProject(payload.projectId)) {
        const { publishLatestBuild } = await import("@/server/project-publish.server");
        const r = await publishLatestBuild(payload.projectId);
        if (!r.ok) console.info(`[publish] auto-publish skipped project=${payload.projectId} reason=${r.error}`);
      }
    } catch (e) {
      console.error("[publish] auto-publish failed", payload.projectId, e);
    }

    // Requirement progress. This build is ready AND still the current
    // revision (CAS above), so its verification is authoritative evidence.
    // Best-effort; never changes the build outcome.
    try {
      const { recordRequirementEvidence } = await import("@/server/prd/prd-progress.server");
      await recordRequirementEvidence({
        projectId: payload.projectId,
        projectRevision: Number(existing.project_revision),
        build: {
          revision: Number(existing.project_revision),
          status: "ready",
          verified: Boolean(verification),
          phoneChecked: Boolean(payload.verification?.visual?.some((s) => s.width <= 480)),
        },
      });
    } catch (e) {
      console.warn("[builds/callback] requirement progress skipped", e instanceof Error ? e.message : String(e));
    }

    // Craft review, now that the preview is live. Advisory only: findings are
    // appended for the polish pass; they never change ready/failed.
    // `craftChecked` records that this step ended and whether the review really ran, so a caller waiting
    // for a design verdict (Quarter's delivery) never mistakes "not reviewed yet" or "review failed" for clean.
    if (verification) {
      const craftStarted = Date.now();
      const shots = payload.verification?.visual ?? [];
      const craft: string[] | null = shots.length
        ? await loadCraftContract(payload.projectId)
            .then((contract) => scoreCraftQA({ shots, contract, projectId: payload.projectId }))
            .catch(() => null)
        : null;
      console.info(
        `[builds/callback] craft QA post-ready notes=${craft?.length ?? "none"} ms=${Date.now() - craftStarted} for ${payload.buildId}`,
      );
      const defects = sanitizeVerificationDefects([...verification.defects, ...(craft ?? [])]);
      await supabaseAdmin
        .from("project_builds")
        .update({
          verification: {
            ...verification,
            craftChecked: craft !== null,
            ...(craft?.length ? { defects, ok: false, evidence: buildEvidence({ ...verification, defects }) } : {}),
          } as never,
        })
        .eq("id", payload.buildId)
        .then(({ error }) => {
          if (error) console.warn("[builds/callback] craft QA save failed", error.message);
        });
    }

    // Acceptance (phase 6): shipping is necessary, not sufficient. When the
    // Test Lab ran for this build, its must-work results decide the verdict —
    // and "could not check" never counts as ready. With no run recorded the
    // readiness helper reproduces the previous rule exactly.
    // Phase 5 — run the Test Lab against the app that is now live, scoped to
    // what this turn changed. Fails open: a testing problem never fails a
    // healthy deploy, it just leaves the verdict unverified.
    await runTestLabForBuild({
      projectId: payload.projectId,
      buildId: payload.buildId,
      url: payload.url,
    }).catch((err: unknown) => console.warn("[builds/callback] test lab failed", err));

    const labCases = await loadCasesForBuild(payload.buildId);
    const readiness = evaluateReadiness({
      shipped: true,
      blockingDefects: [],
      results: labCases,
    });
    {
      // Build + browser gates of the verification pipeline, judged on the
      // DEPLOYED app. "Could not check" is UNAVAILABLE, never PASS or FAIL.
      const { buildGate, browserGate } = await import("@/server/verification/gates");
      const b = buildGate("succeeded");
      const w = browserGate(readiness);
      console.info(`[verification] build=${b.verdict} browser=${w.verdict} build=${payload.buildId}${w.reasons[0] ? ` — ${w.reasons[0]}` : ""}`);
    }
    // The browser/Test Lab run takes time: the verdict may only establish
    // readiness if the project is STILL at this build's revision.
    const { data: nowProj } = await supabaseAdmin.from("projects").select("revision").eq("id", payload.projectId).maybeSingle();
    if (!nowProj || Number(nowProj.revision) !== Number(existing.project_revision)) {
      await supabaseAdmin
        .from("project_builds")
        .update({ stale_reason: `runtime verification finished after project moved to revision ${nowProj?.revision ?? "?"}` })
        .eq("id", payload.buildId);
      console.info(`[revision] stale runtime verdict ignored build=${payload.buildId} build_revision=${existing.project_revision} project_revision=${nowProj?.revision ?? "?"} verdict=${readiness.verdict}`);
      return new Response("ok", { status: 200 });
    }
    await recordBuildOutcome({
      projectId: payload.projectId,
      buildId: payload.buildId,
      shipped: true,
      blockingDefects: [],
      readiness,
      evidence: verification ? buildEvidence(verification) : ["Deployed URL served a real app"],
    });
  } else {
    // status === "failed"
    const message = payload.logs
      ? `${payload.errorMessage}\n\n--- logs ---\n${payload.logs}`
      : payload.errorMessage;

    // BUILD FAILURE RECOVERY (bounded, deterministic): an import of a real
    // package that package.json doesn't list is fixed by adding the package
    // and rebuilding ONCE (shares the build's single retry claim). No AI.
    {
      const failure = classifyBuildFailure(message);
      const pkgs = failure.kind === "missing_dependency" ? failure.packages : [];
      if (!payload.verification && pkgs.length) {
        try {
          const { data: row } = await supabaseAdmin
            .from("project_files")
            .select("content")
            .eq("project_id", payload.projectId)
            .eq("path", "package.json")
            .maybeSingle();
          if (row?.content) {
            const { addMissingDeps } = await import("@/server/engine/deps");
            const next = addMissingDeps(row.content as string, Array.from(new Set(pkgs)));
            if (next !== row.content) {
              await supabaseAdmin
                .from("project_files")
                .update({ content: next })
                .eq("project_id", payload.projectId)
                .eq("path", "package.json");
              const { retryStalledBuild } = await import("@/server/build-retry.server");
              const res = await retryStalledBuild(payload.buildId, { minStuckMs: 0, source: "callback-missing-dep", adoptCurrentRevision: true });
              console.warn(`[build-recovery] added ${pkgs.join(",")} → ${res.outcome}`);
              if (res.outcome === "retried" || res.outcome === "already_claimed") {
                return new Response("ok", { status: 200 });
              }
            }
          }
        } catch (err) {
          console.warn("[build-recovery] missing-dependency rebuild failed", err);
        }
      }
    }

    // Infrastructure failures (hosting edge unreachable, upstream timeout,
    // Cloudflare 5xx) have nothing to do with the user's app. Never surface
    // them: re-run the identical build immediately and silently while the
    // retry budget lasts. Only an exhausted budget writes a failed row, and
    // the retry helper owns that calm message.
    if (!payload.verification && isInfrastructureBuildError(message)) {
      try {
        const { retryStalledBuild } = await import("@/server/build-retry.server");
        const res = await retryStalledBuild(payload.buildId, {
          minStuckMs: 0,
          source: "callback-infra",
        });
        if (res.outcome === "retried" || res.outcome === "already_claimed") {
          console.warn(
            `[builds/callback] silently requeued ${payload.buildId} after infrastructure failure`,
          );
          return new Response("ok", { status: 200 });
        }
      } catch (err) {
        console.warn("[builds/callback] infrastructure requeue failed", err);
      }
    }



    // A pre-deploy browser check failure arrives with structured defects.
    // Score its screenshots too, then persist the report so the client can
    // start a targeted repair instead of guessing from a log tail.
    let failedVerification: Record<string, unknown> | null = null;
    if (payload.verification) {
      const visualDefects = payload.verification.visual?.length
        ? await scoreVisualQA({
            shots: payload.verification.visual,
            projectId: payload.projectId,
          }).catch(() => [])
        : [];
      const { visual: _shots, ...rest } = payload.verification;
      const rawDefects = sanitizeVerificationDefects([
        ...(payload.verification.defects ?? []),
        ...visualDefects,
      ]);
      const judged = await judgeDefects({
        defects: rawDefects,
        projectId: payload.projectId,
      });
      const defects = rawDefects.filter((defect) => !judged.noise.includes(defect));
      failedVerification = {
        ...rest,
        visualChecked: Boolean(payload.verification.visual?.length),
        defects,
        ok: false,
        blocking: judged.blocking,
      };

    }

    const { error: buildUpdateError } = await supabaseAdmin
      .from("project_builds")
      .update({
        status: "failed",
        error_message: message.slice(0, 8000),
        ready_at: new Date().toISOString(),
        ...(failedVerification ? { verification: failedVerification as never } : {}),
      })
      .eq("id", payload.buildId);
    if (buildUpdateError) {
      console.error("Builder callback could not mark build failed", buildUpdateError.message);
      return new Response("Could not save build status", { status: 503 });
    }
    // Refund only when the customer did not get the outcome. A live site
    // with a failed browser expectation or a post-deploy timeout keeps its
    // charge; all incurred cost stays recorded either way.
    if (outcome.refundAllowed) await refundRolledBackBuild(payload.projectId, payload.buildId);
    const failedBlocking = Array.isArray(failedVerification?.blocking)
      ? (failedVerification.blocking as string[])
      : [];
    await recordBuildOutcome({
      projectId: payload.projectId,
      buildId: payload.buildId,
      shipped: false,
      blockingDefects: failedBlocking.length
        ? failedBlocking
        : [payload.errorMessage.slice(0, 500)],
      reason: "build failed",
    });
  }


  return new Response("ok", {
    status: 200,
    headers: { "Content-Type": "text/plain" },
  });
}

/**
 * Turn a verification report into short proof lines the UI can show under a
 * completed build. Evidence, not adjectives.
 */
function buildEvidence(verification: Record<string, unknown>): string[] {
  const out: string[] = [];
  const routes = Array.isArray(verification.routes) ? verification.routes : [];
  const flows = Array.isArray(verification.flows) ? verification.flows : [];
  if (routes.length) out.push(`${routes.length} route(s) loaded without a runtime error`);
  if (flows.length) out.push(`${flows.length} user flow(s) completed end to end`);
  if (verification.visualChecked) out.push("Screenshots reviewed for layout and craft defects");
  if (typeof verification.durationMs === "number") {
    out.push(`Browser check ran for ${Math.round(verification.durationMs / 1000)}s`);
  }
  if (!out.length) out.push("Deployed URL served a real app on Kimble's own probe");
  return out;
}

/**
 * Trust hygiene: a build the user cannot use must not stay on their bill.
 * When Kimble rolls a candidate back (failed probe or a browser-check failure),
 * hand the build's credits back. The RPC is idempotent per build id, so a
 * retried callback can never refund twice.
 */
async function refundRolledBackBuild(projectId: string, buildId: string): Promise<void> {
  try {
    // Exact identity: refund only the charge of THIS build's operation.
    // A build with no operation (attribution unknown) is never refunded by guess.
    const { buildOperation } = await import("@/server/operations.server");
    const { operationId } = await buildOperation(buildId);
    if (!operationId) {
      console.warn(`[builds/callback] no refund for build ${buildId} project=${projectId}: attribution unknown`);
      return;
    }
    const { data, error } = await (supabaseAdmin as never as {
      rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
    }).rpc("refund_build_charge", { _operation_id: operationId, _build_id: buildId });
    if (error) {
      console.error("[builds/callback] rollback refund failed", buildId, error.message);
      return;
    }
    const amount = Number(data ?? 0);
    if (amount > 0) {
      console.info(`[builds/callback] refunded ${amount} credit(s) for operation ${operationId} build ${buildId}`);
    }
  } catch (e) {
    console.error("[builds/callback] rollback refund threw", buildId, (e as Error).message);
  }
}

/** Count late/stale callbacks on the operation (economics: stale-callback rate). */
async function noteStaleCallback(operationId: string): Promise<void> {
  try {
    const { data } = await supabaseAdmin.from("economic_operations" as never).select("metadata").eq("id", operationId).maybeSingle();
    const meta = ((data as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}) as Record<string, unknown>;
    const n = Number(meta.stale_callbacks ?? 0) + 1;
    await supabaseAdmin.from("economic_operations" as never).update({ metadata: { ...meta, stale_callbacks: n } } as never).eq("id", operationId);
  } catch { /* economics only */ }
}

/** Persist builder-reported stage timings and failure class (economics). */
async function recordBuildTimings(
  payload: { buildId: string; status: string; timings?: Record<string, unknown> | undefined; deployed?: boolean },
  failureClass: string | null,
): Promise<void> {
  try {
    const t = (payload.timings ?? {}) as Record<string, number | string | undefined>;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : undefined);
    await supabaseAdmin
      .from("project_builds")
      .update({
        builder_job_id: typeof t.jobId === "string" ? t.jobId : undefined,
        install_ms: num(t.installMs),
        compile_ms: num(t.compileMs),
        browser_ms: num(t.browserMs),
        deploy_ms: num(t.deployMs),
        deployed: payload.status === "ready" ? true : (payload.deployed ?? undefined),
        failure_class: failureClass ?? undefined,
      } as never)
      .eq("id", payload.buildId);
  } catch (e) {
    console.warn("[builds/callback] timings not recorded", (e as Error).message);
  }
}

export const Route = createFileRoute("/api/public/builds/callback")({
  server: {
    handlers: {
      POST: async ({ request }) => handleBuildCallback(request),
    },
  },
});

/**
 * Phase 5 — drive the Test Lab over the freshly deployed app.
 *
 * Scope comes from the turn: the most recent recorded edit tells us which
 * files changed, so an edit only re-runs the must-work checks plus the pages
 * it touched. A first build (no edit record) gets the whole plan.
 *
 * Everything here is best-effort. Any failure leaves no recorded run, which
 * the readiness gate reads as "no Test Lab evidence" — unverified, not ready.
 */
async function runTestLabForBuild(args: {
  projectId: string;
  buildId: string;
  url: string;
}): Promise<void> {
  const { isBrowseConfigured } = await import("@/server/browse-client.server");
  if (!isBrowseConfigured()) return;

  const { data: rows } = await supabaseAdmin
    .from("project_files")
    .select("path, content")
    .eq("project_id", args.projectId);
  const files = (rows ?? []) as Array<{ path: string; content: string }>;
  if (!files.length) return;

  let changedPaths: string[] = [];
  let turnId: string | null = null;
  try {
    // Exact: the edit record of the turn this build belongs to. No turn id →
    // full run (never "the most recent edit on the project").
    const { buildOperation } = await import("@/server/operations.server");
    const ident = await buildOperation(args.buildId);
    if (ident.turnId) {
      const { data: edit } = await supabaseAdmin
        .from("project_edit_history")
        .select("changed_paths, turn_id")
        .eq("project_id", args.projectId)
        .eq("turn_id", ident.turnId)
        .limit(1)
        .maybeSingle();
      const row = edit as { changed_paths?: string[] | null; turn_id?: string | null } | null;
      turnId = ident.turnId;
      changedPaths = row?.changed_paths ?? [];
    }
  } catch {
    /* no edit record — treat as a full run */
  }

  const { buildVerifyPlan } = await import("@/server/verify-plan.server");
  const verify = await buildVerifyPlan({
    files,
    projectId: args.projectId,
    skipFlows: true,
  }).catch(() => null);

  const { runTestLab } = await import("@/server/test-lab.server");
  const outcome = await runTestLab({
    projectId: args.projectId,
    buildId: args.buildId,
    turnId,
    baseUrl: args.url,
    files,
    verify,
    changedPaths,
  });
  if (!outcome.ran) {
    console.info(`[builds/callback] test lab skipped for ${args.buildId}: ${outcome.reason}`);
  }
}
